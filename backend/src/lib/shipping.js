const prisma = require('./prisma')
const { HttpError } = require('../middleware/errorHandler')
const shiprocket = require('./shiprocket')
const { changeOrderStatus } = require('./orderStatus')

// Delivery partner workflow on top of lib/shiprocket.js:
//
//   order ready to pack ─▶ sendToShiprocket   (order appears in the Shiprocket panel)
//                       ─▶ bookCourier        (courier + AWB, pickup booked, label)
//   courier scans       ─▶ applyCourierStatus (webhook / "Refresh tracking":
//                                             shipped → delivered on the FoldX order)
//
// "Ready to pack" = paid online, or a cash-on-delivery order staff confirmed.
// With Settings → Shiprocket "send automatically" on, the first step runs by
// itself; with "book courier automatically" on, the second one does too.

const SYSTEM = 'Shiprocket'

async function getSettings() {
  return prisma.settings.findUnique({ where: { id: 1 } })
}

async function loadOrder(orderId) {
  const order = await prisma.order.findUnique({ where: { id: orderId }, include: { items: true } })
  if (!order) throw new HttpError(404, 'Order not found')
  return order
}

const addEvent = (orderId, message, type = 'shipping', actorName = SYSTEM) =>
  prisma.orderEvent.create({ data: { orderId, type, message, actorName } })

function assertEnabled(settings) {
  if (!shiprocket.isAvailable()) throw new HttpError(503, 'Shiprocket is not connected — add SHIPROCKET_EMAIL and SHIPROCKET_PASSWORD to backend/.env')
  if (!settings?.shiprocketEnabled) throw new HttpError(409, 'Shiprocket is turned off — switch it on in Settings → Delivery partner')
}

// Whole-package size: weights add up; the box is the biggest item's box
async function parcelFor(order, settings) {
  const ids = [...new Set(order.items.map((i) => i.productId).filter(Boolean))]
  const products = ids.length
    ? await prisma.product.findMany({ where: { id: { in: ids } }, select: { id: true, weightKg: true, lengthCm: true, breadthCm: true, heightCm: true } })
    : []
  const byId = Object.fromEntries(products.map((p) => [p.id, p]))
  let weightKg = 0
  let box = { lengthCm: 0, breadthCm: 0, heightCm: 0 }
  for (const item of order.items) {
    const p = byId[item.productId] || {}
    weightKg += (p.weightKg || settings.parcelWeightKg) * item.quantity
    const dims = {
      lengthCm: p.lengthCm || settings.parcelLengthCm,
      breadthCm: p.breadthCm || settings.parcelBreadthCm,
      heightCm: p.heightCm || settings.parcelHeightCm,
    }
    if (dims.lengthCm * dims.breadthCm * dims.heightCm > box.lengthCm * box.breadthCm * box.heightCm) box = dims
  }
  return { weightKg: Math.max(0.1, Math.round(weightKg * 100) / 100), ...box }
}

function readyToPack(order) {
  if (order.status === 'cancelled') return false
  return order.paymentMethod === 'cod' ? !!order.codConfirmedAt : order.paymentStatus === 'paid'
}

// Records a failed call on the order so staff see it, then re-throws
async function recordFailure(orderId, step, err) {
  const message = `${step} failed: ${err.message}`
  await prisma.order.update({ where: { id: orderId }, data: { shipmentError: message } })
  await addEvent(orderId, `⚠ Shiprocket — ${message}`, 'note')
  throw err instanceof HttpError ? err : new HttpError(err.status || 502, message)
}

// ─── Steps ────────────────────────────────────────────────────────────────────

async function sendToShiprocket(orderId, { actorName = SYSTEM } = {}) {
  const settings = await getSettings()
  assertEnabled(settings)
  const order = await loadOrder(orderId)
  if (order.shiprocketOrderId) return order
  if (!readyToPack(order)) {
    throw new HttpError(409, order.paymentMethod === 'cod'
      ? 'Confirm this cash-on-delivery order with the customer first'
      : 'This order isn’t paid yet')
  }

  let created
  try {
    created = await shiprocket.createOrder(order, { pickupLocation: settings.shiprocketPickupLocation, parcel: await parcelFor(order, settings) })
  } catch (err) {
    return recordFailure(order.id, 'Sending the order', err)
  }
  await prisma.order.update({
    where: { id: order.id },
    data: {
      shiprocketOrderId: created.shiprocketOrderId,
      shiprocketShipmentId: created.shipmentId,
      shipmentStatus: 'NEW',
      shipmentError: null,
      ...(order.status === 'pending' && { status: 'processing' }),
    },
  })
  await addEvent(order.id, `Sent to Shiprocket${shiprocket.isMock() ? ' (test mode)' : ''} — order #${created.shiprocketOrderId}${order.status === 'pending' ? '; moved to processing' : ''}`, 'shipping', actorName)
  return loadOrder(order.id)
}

async function bookCourier(orderId, { actorName = SYSTEM, courierId } = {}) {
  let order = await loadOrder(orderId)
  if (!order.shiprocketShipmentId) order = await sendToShiprocket(orderId, { actorName })
  if (order.trackingNumber && order.courier && order.shipmentStatus !== 'CANCELED') {
    throw new HttpError(409, `A courier is already booked (${order.courier} · ${order.trackingNumber})`)
  }

  let awb
  try {
    awb = await shiprocket.assignAwb(order.shiprocketShipmentId, courierId)
  } catch (err) {
    return recordFailure(order.id, 'Booking a courier', err)
  }
  await prisma.order.update({
    where: { id: order.id },
    data: {
      courier: awb.courierName,
      trackingNumber: awb.awb,
      trackingUrl: shiprocket.trackingPageUrl(awb.awb),
      shipmentStatus: 'AWB ASSIGNED',
      shipmentError: null,
    },
  })
  await addEvent(order.id, `Courier booked: ${awb.courierName} · AWB ${awb.awb}`, 'shipping', actorName)

  // Pickup and label failures don't undo the booking — staff can retry them
  try {
    const pickup = await shiprocket.requestPickup(order.shiprocketShipmentId)
    await prisma.order.update({ where: { id: order.id }, data: { pickupScheduledAt: pickup.scheduledAt, shipmentStatus: 'PICKUP SCHEDULED' } })
    await addEvent(order.id, `Pickup booked${pickup.scheduledAt ? ` for ${pickup.scheduledAt.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}` : ''}`, 'shipping', actorName)
  } catch (err) {
    await recordFailure(order.id, 'Booking the pickup', err).catch(() => {})
  }
  await fetchLabel(order.id).catch(() => {})
  return loadOrder(order.id)
}

async function fetchLabel(orderId) {
  const order = await loadOrder(orderId)
  if (!order.shiprocketShipmentId) throw new HttpError(409, 'Send this order to Shiprocket first')
  let url
  try {
    url = await shiprocket.generateLabel(order.shiprocketShipmentId)
  } catch (err) {
    return recordFailure(order.id, 'Creating the shipping label', err)
  }
  if (url) await prisma.order.update({ where: { id: order.id }, data: { labelUrl: url } })
  return loadOrder(order.id)
}

// Shiprocket status text → what it means for the FoldX order
function classify(status) {
  const s = String(status || '').toUpperCase()
  if (!s) return null
  if (s.startsWith('RTO') || s.includes('RETURN')) return 'returning'
  if (s.includes('CANCEL')) return 'cancelled'
  if (s === 'DELIVERED') return 'delivered'
  if (/PICKED UP|SHIPPED|IN TRANSIT|OUT FOR DELIVERY|REACHED|DESTINATION|MISROUTED|DELAYED|UNDELIVERED|OUT FOR PICKUP/.test(s)) {
    return s.includes('OUT FOR PICKUP') ? null : 'shipped'
  }
  return null
}

// Applies a courier status (from the webhook or a tracking refresh)
async function applyCourierStatus(orderId, { status, expectedDelivery, trackUrl, awb, courierName }) {
  const order = await loadOrder(orderId)
  const text = String(status || '').toUpperCase()
  const changed = text && text !== order.shipmentStatus
  await prisma.order.update({
    where: { id: order.id },
    data: {
      ...(text && { shipmentStatus: text }),
      ...(expectedDelivery && { expectedDelivery }),
      ...(trackUrl && { trackingUrl: trackUrl }),
      ...(awb && !order.trackingNumber && { trackingNumber: awb, trackingUrl: trackUrl || shiprocket.trackingPageUrl(awb) }),
      ...(courierName && !order.courier && { courier: courierName }),
    },
  })
  if (!changed) return
  await addEvent(order.id, `Courier update: ${text}`)

  const kind = classify(text)
  const rank = { pending: 0, processing: 1, shipped: 2, delivered: 3 }
  try {
    if (kind === 'shipped' && rank[order.status] < 2) await changeOrderStatus(order, 'shipped', { actorName: SYSTEM })
    if (kind === 'delivered' && order.status !== 'delivered' && order.status !== 'cancelled') {
      await changeOrderStatus(order, 'delivered', { actorName: SYSTEM })
    }
  } catch (err) {
    // e.g. an unconfirmed COD order — leave it to staff
    await addEvent(order.id, `⚠ Couldn't update the order status from the courier: ${err.message}`, 'note')
  }
  if (kind === 'returning') {
    await addEvent(order.id, `⚠ The parcel is being returned to you (${text}). Check it on arrival, then cancel/refund the order${order.paymentMethod === 'cod' ? ' and mark it as refused' : ''}.`, 'note')
  }
}

async function refreshTracking(orderId) {
  const order = await loadOrder(orderId)
  if (!order.trackingNumber) throw new HttpError(409, 'No courier booked yet')
  if (!shiprocket.isAvailable()) throw new HttpError(503, 'Shiprocket is not connected')
  let t
  try {
    t = await shiprocket.track(order.trackingNumber)
  } catch (err) {
    throw new HttpError(err.status === 404 ? 404 : 502, `Tracking: ${err.message}`)
  }
  await applyCourierStatus(order.id, { status: t.status, expectedDelivery: t.expectedDelivery, trackUrl: t.trackUrl })
  return loadOrder(order.id)
}

async function cancelShipment(orderId, { actorName = SYSTEM } = {}) {
  const order = await loadOrder(orderId)
  if (!order.shiprocketOrderId) throw new HttpError(409, 'This order isn’t in Shiprocket')
  if (classify(order.shipmentStatus) === 'shipped' || classify(order.shipmentStatus) === 'delivered') {
    throw new HttpError(409, 'The courier already has this parcel — it can’t be cancelled in Shiprocket now')
  }
  try {
    await shiprocket.cancelOrder(order.shiprocketOrderId)
  } catch (err) {
    return recordFailure(order.id, 'Cancelling in Shiprocket', err)
  }
  // Cleared so the order can be sent again later if it's re-opened
  await prisma.order.update({
    where: { id: order.id },
    data: {
      shiprocketOrderId: null, shiprocketShipmentId: null, shipmentStatus: 'CANCELED', shipmentError: null,
      labelUrl: null, pickupScheduledAt: null, expectedDelivery: null,
      ...(order.trackingUrl?.includes('shiprocket') && { courier: null, trackingNumber: null, trackingUrl: null }),
    },
  })
  await addEvent(order.id, 'Shipment cancelled in Shiprocket', 'shipping', actorName)
  return loadOrder(order.id)
}

// ─── Automatic hand-off ───────────────────────────────────────────────────────
// Called (without awaiting) after an order becomes ready to pack. Never throws:
// a failure is already written to the order's timeline for staff.
async function autoDispatch(orderId) {
  try {
    const settings = await getSettings()
    if (!shiprocket.isAvailable() || !settings?.shiprocketEnabled || !settings.shiprocketAutoCreate) return
    await sendToShiprocket(orderId)
    if (settings.shiprocketAutoShip) await bookCourier(orderId)
  } catch (err) {
    console.error(`[shipping] auto-dispatch of ${orderId} failed: ${err.message}`)
  }
}

// When staff cancel an order that's still waiting for pickup, cancel it in Shiprocket too
async function cancelIfShipmentPending(orderId) {
  try {
    const order = await loadOrder(orderId)
    if (order.shiprocketOrderId && !['shipped', 'delivered'].includes(classify(order.shipmentStatus))) {
      await cancelShipment(orderId)
    }
  } catch (err) {
    console.error(`[shipping] cancelling ${orderId} in Shiprocket failed: ${err.message}`)
  }
}

// ─── Delivery checks for shoppers ─────────────────────────────────────────────
const serviceCache = new Map() // pincode|cod → { at, result }
const SIX_HOURS = 6 * 60 * 60 * 1000

async function checkPincode(pincode, { cod = false } = {}) {
  const settings = await getSettings()
  if (!shiprocket.isAvailable() || !settings?.shiprocketEnabled || !/^\d{6}$/.test(settings.pickupPincode || '')) {
    return { available: false }
  }
  const key = `${pincode}|${cod ? 1 : 0}`
  const hit = serviceCache.get(key)
  if (hit && Date.now() - hit.at < SIX_HOURS) return hit.result
  const r = await shiprocket.checkServiceability({
    pickupPincode: settings.pickupPincode, deliveryPincode: pincode, weightKg: settings.parcelWeightKg, cod,
  })
  // Packing takes a working day or two before the courier's own estimate starts
  const result = {
    available: true,
    serviceable: r.serviceable,
    cod: r.cod,
    minDays: r.minDays != null ? r.minDays + 1 : null,
    maxDays: r.maxDays != null ? r.maxDays + 2 : null,
  }
  if (serviceCache.size > 5000) serviceCache.clear()
  serviceCache.set(key, { at: Date.now(), result })
  return result
}

module.exports = {
  sendToShiprocket, bookCourier, fetchLabel, refreshTracking, cancelShipment,
  applyCourierStatus, autoDispatch, cancelIfShipmentPending, checkPincode, classify,
}
