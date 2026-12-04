const prisma = require('./prisma')
const { HttpError } = require('../middleware/errorHandler')
const { deductStock, restoreStock } = require('./stock')
const { recordCapture } = require('./ledger')

// Order status changes, shared by staff (admin → order page) and the courier
// webhook (Shiprocket marking a parcel shipped / delivered), so stock, coupons
// and cash-on-delivery collection are handled the same way whoever moves it.

// Records a coupon use. The conditional increment means two shoppers can't
// both take the last use of a limited code; if that happens after payment,
// the order still stands (they paid the discounted price) and is flagged.
async function redeemCoupon(tx, { couponId, orderId, email, discount }) {
  const coupon = await tx.coupon.findUnique({ where: { id: couponId } })
  if (!coupon) return
  const { count } = await tx.coupon.updateMany({
    where: { id: couponId, ...(coupon.usageLimit != null && { usedCount: { lt: coupon.usageLimit } }) },
    data: { usedCount: { increment: 1 } },
  })
  if (!count) {
    await tx.coupon.update({ where: { id: couponId }, data: { usedCount: { increment: 1 } } })
    await tx.orderEvent.create({ data: { orderId, type: 'note', message: `⚠ Discount ${coupon.code} went over its usage limit with this order`, actorName: 'System' } })
  }
  await tx.couponRedemption.create({ data: { couponId, orderId, email: email.trim().toLowerCase(), discount } })
}

// Cancelling frees the coupon use again; un-cancelling takes it back
async function releaseCoupon(tx, orderId) {
  const redemptions = await tx.couponRedemption.findMany({ where: { orderId } })
  for (const r of redemptions) {
    await tx.couponRedemption.delete({ where: { id: r.id } })
    await tx.coupon.updateMany({ where: { id: r.couponId, usedCount: { gt: 0 } }, data: { usedCount: { decrement: 1 } } })
  }
}

const orderLines = (items) => items.map((i) => ({ productId: i.productId, variantId: i.variantId, quantity: i.quantity }))

// Moves `current` (an order with items) to `status`. Throws HttpError if the
// change isn't allowed. Does nothing if it's already in that status.
async function changeOrderStatus(current, status, { actorName, cancelReason = null, codRefused: refusedAtDelivery = false } = {}) {
  if (current.status === status) return
  const isCod = current.paymentMethod === 'cod'
  // A COD order isn't packed until someone has confirmed it with the customer
  if (isCod && !current.codConfirmedAt && ['processing', 'shipped', 'delivered'].includes(status)) {
    throw new HttpError(409, 'Confirm this cash-on-delivery order with the customer first')
  }
  const codRefused = isCod && status === 'cancelled' && refusedAtDelivery
  const cashCollected = isCod && status === 'delivered' && current.paymentStatus === 'pending'

  const lines = orderLines(current.items)
  const cancelling = status === 'cancelled'
  const reopening = current.status === 'cancelled'

  await prisma.$transaction(async (tx) => {
    let stockDeducted = current.stockDeducted
    let stockNote = null
    if (cancelling && current.stockDeducted) {
      await restoreStock(tx, lines, { orderId: current.id, actorName, reason: 'cancel' })
      stockDeducted = false
      stockNote = 'Items returned to stock'
    } else if (reopening && !current.stockDeducted) {
      const oversold = await deductStock(tx, lines, { orderId: current.id, actorName, reason: 'sale' })
      stockDeducted = true
      stockNote = oversold.length ? `⚠ Not enough stock to re-reserve: ${oversold.join('; ')}` : 'Items deducted from stock again'
    }
    if (cancelling) await releaseCoupon(tx, current.id)
    if (reopening && current.couponId) {
      await redeemCoupon(tx, { couponId: current.couponId, orderId: current.id, email: current.customerEmail, discount: current.discount })
    }
    await tx.order.update({
      where: { id: current.id },
      data: {
        status,
        stockDeducted,
        ...(cancelling && { cancelReason }),
        ...(codRefused && { codRefused: true }),
        ...(cashCollected && { paymentStatus: 'paid' }),
      },
    })
    const reasonSuffix = cancelling && cancelReason ? ` — ${cancelReason}` : ''
    await tx.orderEvent.create({
      data: { orderId: current.id, type: 'status', message: `Status changed from ${current.status} to ${status}${reasonSuffix}`, actorName },
    })
    if (stockNote) {
      await tx.orderEvent.create({ data: { orderId: current.id, type: 'status', message: stockNote, actorName } })
    }
    if (cashCollected) {
      await recordCapture(tx, current, { actorName })
      await tx.orderEvent.create({ data: { orderId: current.id, type: 'status', message: `Cash collected on delivery — ₹${current.total.toLocaleString('en-IN')}`, actorName } })
    }
    if (codRefused) {
      await tx.orderEvent.create({ data: { orderId: current.id, type: 'note', message: 'Customer refused the cash-on-delivery parcel (RTO). Repeated refusals stop COD for this customer.', actorName } })
    }
  })
  // Let the customer know (shipped / delivered / cancelled); fresh copy for courier + tracking details
  if (['shipped', 'delivered', 'cancelled'].includes(status)) {
    const fresh = await prisma.order.findUnique({ where: { id: current.id } })
    if (fresh) require('./emails').orderStatusChanged(fresh, status)
  }
}

module.exports = { redeemCoupon, releaseCoupon, orderLines, changeOrderStatus }
