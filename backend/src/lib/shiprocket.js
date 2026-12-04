// Shiprocket API client (https://apiv2.shiprocket.in/v1/external).
//
// Live mode = SHIPROCKET_EMAIL + SHIPROCKET_PASSWORD are set in backend/.env
// (an *API user* created in Shiprocket → Settings → API, not the main login).
// Without them, local development runs in mock mode: every call succeeds with
// made-up ids so the whole flow can be tried without a Shiprocket account.
// In production without credentials the integration is simply unavailable.

const BASE_URL = 'https://apiv2.shiprocket.in/v1/external'

function isLive() {
  return !!(process.env.SHIPROCKET_EMAIL && process.env.SHIPROCKET_PASSWORD)
}

function isMock() {
  return !isLive() && process.env.NODE_ENV !== 'production'
}

function isAvailable() {
  return isLive() || isMock()
}

class ShiprocketError extends Error {
  constructor(message, status) {
    super(message)
    this.status = status
  }
}

// ─── Auth ─────────────────────────────────────────────────────────────────────
// Tokens last 10 days; refreshed after 9, or straight away if one is rejected.
let cachedToken = null
let tokenExpiresAt = 0

async function login() {
  const res = await fetch(`${BASE_URL}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: process.env.SHIPROCKET_EMAIL, password: process.env.SHIPROCKET_PASSWORD }),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok || !data.token) throw new ShiprocketError(`Shiprocket login failed: ${data.message || res.status}`, 502)
  cachedToken = data.token
  tokenExpiresAt = Date.now() + 9 * 24 * 60 * 60 * 1000
  return cachedToken
}

async function getToken() {
  return cachedToken && Date.now() < tokenExpiresAt ? cachedToken : login()
}

// Shiprocket reports errors as { message } or { errors: { field: [msg] } }
function errorText(data, status) {
  if (data?.errors && typeof data.errors === 'object') {
    const msgs = Object.values(data.errors).flat().filter(Boolean)
    if (msgs.length) return msgs.join('; ')
  }
  return data?.message || `Shiprocket request failed (${status})`
}

async function api(path, { method = 'GET', body } = {}, retried = false) {
  const token = await getToken()
  const res = await fetch(`${BASE_URL}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  if (res.status === 401 && !retried) {
    cachedToken = null
    return api(path, { method, body }, true)
  }
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new ShiprocketError(errorText(data, res.status), res.status >= 500 ? 502 : 400)
  return data
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

const pad = (n) => String(n).padStart(2, '0')
// "YYYY-MM-DD HH:mm" in India time, the format Shiprocket expects
function orderDate(date) {
  const d = new Date(new Date(date).getTime() + 5.5 * 60 * 60 * 1000)
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`
}

// Last 10 digits — Shiprocket rejects +91 / spaces
const phone10 = (p) => String(p ?? '').replace(/\D/g, '').slice(-10)

const mockId = () => String(Math.floor(100000000 + Math.random() * 899999999))

// Public tracking page for an AWB
const trackingPageUrl = (awb) => (awb ? `https://shiprocket.co/tracking/${encodeURIComponent(awb)}` : null)

// ─── API calls ────────────────────────────────────────────────────────────────

// Builds Shiprocket's "adhoc order" from a FoldX order. `parcel` is
// { weightKg, lengthCm, breadthCm, heightCm } for the whole package.
function buildOrderPayload(order, { pickupLocation, parcel }) {
  const a = order.address || {}
  const [firstName, ...rest] = String(a.name || order.customerName).trim().split(/\s+/)
  const items = order.items.map((i) => {
    const p = i.productSnapshot || {}
    const variant = [p.variant, p.customLeather && `${p.customLeather} (custom)`].filter(Boolean).join(', ')
    return {
      name: variant ? `${p.name} — ${variant}` : p.name,
      sku: p.sku || p.id || i.productId || i.id,
      units: i.quantity,
      selling_price: p.price,
      discount: '',
      tax: p.gstRate ?? '',
      hsn: p.hsnCode || '',
    }
  })
  const subTotal = order.items.reduce((s, i) => s + (i.productSnapshot?.price ?? 0) * i.quantity, 0)
  return {
    order_id: order.id,
    order_date: orderDate(order.createdAt),
    pickup_location: pickupLocation,
    comment: order.giftWrap ? `Gift wrap${order.giftNote ? ` — note: ${order.giftNote}` : ''}` : '',
    billing_customer_name: firstName,
    billing_last_name: rest.join(' '),
    billing_address: a.line1,
    billing_city: a.city,
    billing_pincode: a.pincode,
    billing_state: a.state,
    billing_country: 'India',
    billing_email: a.email || order.customerEmail,
    billing_phone: phone10(a.phone),
    shipping_is_billing: true,
    order_items: items,
    payment_method: order.paymentMethod === 'cod' ? 'COD' : 'Prepaid',
    shipping_charges: order.shipping || 0,
    giftwrap_charges: order.giftWrapFee || 0,
    transaction_charges: order.codFee || 0,
    total_discount: order.discount || 0,
    sub_total: subTotal,
    length: parcel.lengthCm,
    breadth: parcel.breadthCm,
    height: parcel.heightCm,
    weight: parcel.weightKg,
  }
}

// → { shiprocketOrderId, shipmentId }
async function createOrder(order, opts) {
  const payload = buildOrderPayload(order, opts)
  if (isMock()) return { shiprocketOrderId: mockId(), shipmentId: mockId() }
  const data = await api('/orders/create/adhoc', { method: 'POST', body: payload })
  if (!data.order_id || !data.shipment_id) throw new ShiprocketError(errorText(data, 400), 400)
  return { shiprocketOrderId: String(data.order_id), shipmentId: String(data.shipment_id) }
}

// Picks a courier (Shiprocket's recommended one unless courierId is given)
// and issues the AWB. Charges the Shiprocket wallet. → { awb, courierName }
async function assignAwb(shipmentId, courierId) {
  if (isMock()) return { awb: `MOCK${mockId()}`, courierName: 'Delhivery Surface (test)' }
  const data = await api('/courier/assign/awb', {
    method: 'POST',
    body: { shipment_id: Number(shipmentId), ...(courierId && { courier_id: Number(courierId) }) },
  })
  const d = data?.response?.data
  if (data.awb_assign_status !== 1 || !d?.awb_code) {
    throw new ShiprocketError(d?.awb_assign_error || errorText(data, 400), 400)
  }
  return { awb: d.awb_code, courierName: d.courier_name }
}

// Books the courier pickup. → { scheduledAt: Date|null }
async function requestPickup(shipmentId) {
  if (isMock()) return { scheduledAt: new Date(Date.now() + 24 * 60 * 60 * 1000) }
  const data = await api('/courier/generate/pickup', { method: 'POST', body: { shipment_id: [Number(shipmentId)] } })
  const date = data?.response?.pickup_scheduled_date
  return { scheduledAt: date ? new Date(date) : null }
}

// → label PDF url
async function generateLabel(shipmentId) {
  if (isMock()) return null
  const data = await api('/courier/generate/label', { method: 'POST', body: { shipment_id: [Number(shipmentId)] } })
  if (!data.label_url) throw new ShiprocketError(data.response || errorText(data, 400), 400)
  return data.label_url
}

// → { status, expectedDelivery, trackUrl } — status is Shiprocket's text, e.g. "IN TRANSIT"
async function track(awb) {
  if (isMock()) return { status: 'IN TRANSIT', expectedDelivery: new Date(Date.now() + 3 * 24 * 60 * 60 * 1000), trackUrl: trackingPageUrl(awb) }
  const data = await api(`/courier/track/awb/${encodeURIComponent(awb)}`)
  const t = data?.tracking_data
  if (!t) throw new ShiprocketError('No tracking data yet', 404)
  if (t.error) throw new ShiprocketError(t.error, 404)
  const latest = t.shipment_track?.[0] || {}
  const edd = latest.edd || t.etd
  return {
    status: String(latest.current_status || '').toUpperCase() || null,
    expectedDelivery: edd && !Number.isNaN(new Date(edd).getTime()) ? new Date(edd) : null,
    trackUrl: t.track_url || trackingPageUrl(awb),
  }
}

async function cancelOrder(shiprocketOrderId) {
  if (isMock()) return
  await api('/orders/cancel', { method: 'POST', body: { ids: [Number(shiprocketOrderId)] } })
}

// Can couriers deliver from the pickup pincode to this one?
// → { serviceable, cod, minDays, maxDays } — days from dispatch
async function checkServiceability({ pickupPincode, deliveryPincode, weightKg, cod }) {
  if (isMock()) {
    // Same first digit = same postal region = faster; pincodes starting 9 (army post) aren't served
    if (deliveryPincode.startsWith('9')) return { serviceable: false, cod: false, minDays: null, maxDays: null }
    const near = pickupPincode && pickupPincode[0] === deliveryPincode[0]
    return { serviceable: true, cod: true, minDays: near ? 2 : 4, maxDays: near ? 4 : 7 }
  }
  const qs = new URLSearchParams({ pickup_postcode: pickupPincode, delivery_postcode: deliveryPincode, weight: String(weightKg), cod: cod ? '1' : '0' })
  let data
  try {
    data = await api(`/courier/serviceability/?${qs}`)
  } catch (err) {
    // Unserviceable pincodes come back as a 404
    if (err.status === 400 || /not serviceable|no courier/i.test(err.message)) return { serviceable: false, cod: false, minDays: null, maxDays: null }
    throw err
  }
  const couriers = data?.data?.available_courier_companies ?? []
  if (!couriers.length) return { serviceable: false, cod: false, minDays: null, maxDays: null }
  const days = couriers.map((c) => Number(c.estimated_delivery_days)).filter((n) => Number.isFinite(n) && n > 0)
  return {
    serviceable: true,
    cod: couriers.some((c) => Number(c.cod) === 1),
    minDays: days.length ? Math.min(...days) : null,
    maxDays: days.length ? Math.max(...days) : null,
  }
}

module.exports = {
  isLive, isMock, isAvailable, ShiprocketError, trackingPageUrl,
  createOrder, assignAwb, requestPickup, generateLabel, track, cancelOrder, checkServiceability,
}
