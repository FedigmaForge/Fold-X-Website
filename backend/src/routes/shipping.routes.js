const crypto = require('crypto')
const { Router } = require('express')
const prisma = require('../lib/prisma')
const { asyncRoute, HttpError } = require('../middleware/errorHandler')
const shipping = require('../lib/shipping')

const router = Router()

// GET /api/shipping/check?pincode=110001&cod=1
// → { available: false } when the delivery partner isn't set up, else
//   { available: true, serviceable, cod, minDays, maxDays } (days from ordering)
router.get('/shipping/check', asyncRoute(async (req, res) => {
  const pincode = String(req.query.pincode ?? '').trim()
  if (!/^[1-9]\d{5}$/.test(pincode)) throw new HttpError(400, 'Please enter a valid 6-digit pincode')
  try {
    res.json(await shipping.checkPincode(pincode, { cod: req.query.cod === '1' }))
  } catch (err) {
    console.error(`[shipping] pincode check failed: ${err.message}`)
    res.json({ available: false })
  }
}))

// POST /api/webhooks/courier-status — Shiprocket's tracking webhook.
// Set it up in Shiprocket → Settings → API → Webhooks with this URL and, as
// the token, the value of SHIPROCKET_WEBHOOK_TOKEN. (Shiprocket refuses URLs
// containing words like "shiprocket", hence the neutral path.)
function tokenMatches(given) {
  const expected = process.env.SHIPROCKET_WEBHOOK_TOKEN
  if (!expected || typeof given !== 'string') return false
  const a = Buffer.from(given)
  const b = Buffer.from(expected)
  return a.length === b.length && crypto.timingSafeEqual(a, b)
}

router.post('/webhooks/courier-status', asyncRoute(async (req, res) => {
  if (!tokenMatches(req.get('x-api-key'))) return res.status(401).json({ error: 'Invalid token' })
  const b = req.body ?? {}
  const awb = b.awb ? String(b.awb) : null
  const or = [
    awb && { trackingNumber: awb },
    b.order_id && { id: String(b.order_id) }, // FoldX order id, sent as Shiprocket's channel order id
    b.sr_order_id && { shiprocketOrderId: String(b.sr_order_id) },
  ].filter(Boolean)
  const order = or.length ? await prisma.order.findFirst({ where: { OR: or }, select: { id: true } }) : null
  // Always 200 so Shiprocket doesn't keep retrying updates for orders that aren't ours
  if (!order) return res.json({ ok: true, matched: false })

  const etd = b.etd ? new Date(b.etd) : null
  await shipping.applyCourierStatus(order.id, {
    status: b.current_status || b.shipment_status,
    expectedDelivery: etd && !Number.isNaN(etd.getTime()) ? etd : null,
    awb,
    courierName: b.courier_name || null,
  })
  res.json({ ok: true, matched: true })
}))

module.exports = router
