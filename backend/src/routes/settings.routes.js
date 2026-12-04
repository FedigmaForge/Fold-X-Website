const { Router } = require('express')
const prisma = require('../lib/prisma')
const { requireAdmin, requireRole } = require('../middleware/auth')
const { asyncRoute, HttpError } = require('../middleware/errorHandler')
const { logAudit } = require('../lib/audit')
const { CATALOG_WRITE_ROLES } = require('../lib/roles')
const { cleanLeathers } = require('../lib/customisation')
const { gstinProblem } = require('../lib/gstin')

const router = Router()

async function getOrCreateSettings() {
  const existing = await prisma.settings.findUnique({ where: { id: 1 } })
  if (existing) return existing
  return prisma.settings.create({ data: { id: 1 } })
}

// Never sent to the storefront: payment key, the owner's registered names
// (the site trades as FoldX only) and internal cost figures
const PRIVATE_KEYS = [
  'razorpayKeyId', 'legalName', 'tradeName', 'businessType', 'shippingCostPerOrder',
  'shiprocketAutoCreate', 'shiprocketAutoShip', 'shiprocketPickupLocation', 'pickupPincode',
  'parcelWeightKg', 'parcelLengthCm', 'parcelBreadthCm', 'parcelHeightCm',
  'cartRemindersEnabled', 'cartReminder1Hours', 'cartReminder2Hours', 'cartReminderCode',
]

// GET /api/settings — public subset the storefront needs (Navbar/Footer/checkout)
router.get('/settings', asyncRoute(async (req, res) => {
  const s = await getOrCreateSettings()
  res.json(Object.fromEntries(Object.entries(s).filter(([k]) => !PRIVATE_KEYS.includes(k))))
}))

// GET /api/admin/settings — full settings including razorpayKeyId
router.get('/admin/settings', requireAdmin, asyncRoute(async (req, res) => {
  res.json(await getOrCreateSettings())
}))

// PUT /api/admin/settings
router.put('/admin/settings', requireRole(...CATALOG_WRITE_ROLES), asyncRoute(async (req, res) => {
  await getOrCreateSettings()
  // Whitelist fields explicitly — the settings store's client-side state
  // carries extra keys (e.g. `hydrated`) that aren't real Settings columns,
  // and Prisma throws on unknown keys rather than silently ignoring them.
  const data = {}
  for (const key of [
    'storeName', 'tagline', 'announcementBar', 'freeShippingThreshold',
    'supportEmail', 'supportPhone', 'address', 'instagramHandle', 'currency', 'razorpayKeyId', 'gstin', 'legalName', 'tradeName', 'businessType', 'state', 'defaultHsnCode', 'defaultGstRate',
    'flatShippingFee', 'giftWrapFee', 'returnWindowDays',
    'codEnabled', 'codFee', 'codMaxOrder', 'codMaxRefusals', 'codMaxOpen',
    'shippingCostPerOrder', 'require2FA',
    'customisationEnabled', 'customLeathers', 'customisationNote',
    'shiprocketEnabled', 'shiprocketAutoCreate', 'shiprocketAutoShip', 'shiprocketPickupLocation', 'pickupPincode',
    'parcelWeightKg', 'parcelLengthCm', 'parcelBreadthCm', 'parcelHeightCm',
    'cartRemindersEnabled', 'cartReminder1Hours', 'cartReminder2Hours', 'cartReminderCode',
  ]) {
    if (req.body[key] !== undefined) data[key] = req.body[key]
  }
  if (data.freeShippingThreshold !== undefined) data.freeShippingThreshold = Number(data.freeShippingThreshold)
  if (data.codEnabled !== undefined) data.codEnabled = !!data.codEnabled
  for (const key of ['gstin', 'legalName', 'tradeName', 'businessType', 'state']) {
    if (data[key] !== undefined) data[key] = String(data[key] ?? '').trim().slice(0, 120)
  }
  if (data.gstin !== undefined) data.gstin = data.gstin.toUpperCase().replace(/\s+/g, '')
  if (data.gstin !== undefined || data.state !== undefined) {
    const current = await getOrCreateSettings()
    const problem = gstinProblem(data.gstin ?? current.gstin, data.state ?? current.state)
    if (problem) throw new HttpError(400, problem)
  }
  if (data.customisationEnabled !== undefined) data.customisationEnabled = !!data.customisationEnabled
  if (data.customLeathers !== undefined) data.customLeathers = cleanLeathers(data.customLeathers)
  if (data.customisationNote !== undefined) {
    data.customisationNote = String(data.customisationNote ?? '').trim()
    if (data.customisationNote.length > 200) throw new HttpError(400, 'The customisation note must be 200 characters or fewer')
  }
  if (data.require2FA !== undefined) {
    data.require2FA = !!data.require2FA
    // Forcing two-step login on everyone is a Super Admin decision; the
    // settings form sends the current value back, so only block real changes
    const current = await getOrCreateSettings()
    if (data.require2FA !== current.require2FA && req.user.role !== 'superadmin') {
      throw new HttpError(403, 'Only the Super Admin can change whether two-step login is required')
    }
  }
  for (const key of ['flatShippingFee', 'giftWrapFee', 'returnWindowDays', 'codFee', 'codMaxOrder', 'codMaxRefusals', 'codMaxOpen', 'shippingCostPerOrder']) {
    if (data[key] === undefined) continue
    data[key] = Number(data[key])
    if (!Number.isFinite(data[key]) || data[key] < 0) throw new HttpError(400, `${key} must be 0 or more`)
  }
  for (const key of ['returnWindowDays', 'codMaxRefusals', 'codMaxOpen']) {
    if (data[key] !== undefined) data[key] = Math.round(data[key])
  }
  if (data.defaultGstRate !== undefined) {
    data.defaultGstRate = Number(data.defaultGstRate)
    if (!Number.isFinite(data.defaultGstRate) || data.defaultGstRate < 0 || data.defaultGstRate > 100) {
      throw new HttpError(400, 'Default GST rate must be a percentage between 0 and 100')
    }
  }

  for (const key of ['shiprocketEnabled', 'shiprocketAutoCreate', 'shiprocketAutoShip']) {
    if (data[key] !== undefined) data[key] = !!data[key]
  }
  if (data.shiprocketPickupLocation !== undefined) {
    data.shiprocketPickupLocation = String(data.shiprocketPickupLocation ?? '').trim().slice(0, 60)
    if (!data.shiprocketPickupLocation) throw new HttpError(400, 'Enter the pickup location name exactly as it appears in Shiprocket')
  }
  if (data.pickupPincode !== undefined) {
    data.pickupPincode = String(data.pickupPincode ?? '').trim()
    if (data.pickupPincode && !/^[1-9]\d{5}$/.test(data.pickupPincode)) throw new HttpError(400, 'Pickup pincode must be 6 digits')
  }
  for (const key of ['parcelWeightKg', 'parcelLengthCm', 'parcelBreadthCm', 'parcelHeightCm']) {
    if (data[key] === undefined) continue
    data[key] = Number(data[key])
    if (!Number.isFinite(data[key]) || data[key] <= 0) throw new HttpError(400, 'Parcel weight and size must be more than 0')
  }

  if (data.cartRemindersEnabled !== undefined) data.cartRemindersEnabled = !!data.cartRemindersEnabled
  for (const key of ['cartReminder1Hours', 'cartReminder2Hours']) {
    if (data[key] === undefined) continue
    data[key] = Number(data[key])
    if (!Number.isFinite(data[key]) || data[key] < 0 || data[key] > 24 * 14) throw new HttpError(400, 'Reminder times must be between 0 and 336 hours')
  }
  if (data.cartReminder1Hours !== undefined && data.cartReminder1Hours < 0.5) throw new HttpError(400, 'The first reminder must wait at least 30 minutes')
  if (data.cartReminder2Hours && data.cartReminder1Hours !== undefined && data.cartReminder2Hours <= data.cartReminder1Hours) {
    throw new HttpError(400, 'The second reminder must come after the first (or set it to 0 to send only one)')
  }
  if (data.cartReminderCode !== undefined) {
    data.cartReminderCode = String(data.cartReminderCode ?? '').trim().toUpperCase().slice(0, 40)
    if (data.cartReminderCode) {
      const c = await prisma.coupon.findUnique({ where: { code: data.cartReminderCode } })
      if (!c || c.isAutomatic) throw new HttpError(400, `There's no discount code "${data.cartReminderCode}" — create it in Discounts first`)
    }
  }

  const updated = await prisma.settings.update({ where: { id: 1 }, data })
  await logAudit({ actor: req.user, action: 'settings.update', entityType: 'Settings', entityId: '1', summary: 'Updated store settings' })
  res.json(updated)
}))

module.exports = router
