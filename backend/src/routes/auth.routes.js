const { Router } = require('express')
const crypto = require('crypto')
const bcrypt = require('bcryptjs')
const prisma = require('../lib/prisma')
const { signToken } = require('../lib/jwt')
const { asyncRoute, HttpError } = require('../middleware/errorHandler')
const { isDemoPassword } = require('../lib/startupChecks')
const { requireAuth } = require('../middleware/auth')
const emails = require('../lib/emails')
const { siteUrl } = require('../lib/mailer')
const { ADMIN_ROLES } = require('../lib/roles')

const router = Router()

function toPublicUser(user) {
  return { id: user.id, name: user.name, email: user.email, role: user.role }
}

const MIN_PASSWORD = 8
const normEmail = (e) => String(e ?? '').trim().toLowerCase()
function checkNewPassword(password) {
  const p = String(password ?? '')
  if (p.length < MIN_PASSWORD) throw new HttpError(400, `Password must be at least ${MIN_PASSWORD} characters`)
  if (p.length > 200) throw new HttpError(400, 'Password is too long')
  if (['password', '12345678', '123456789', 'password123', 'admin123', 'qwerty123'].includes(p.toLowerCase())) {
    throw new HttpError(400, 'Please choose a less common password')
  }
  return p
}
// Older accounts may have been saved with capitals in the email
const findByEmail = async (email) =>
  (await prisma.user.findUnique({ where: { email: normEmail(email) } })) ??
  (await prisma.user.findUnique({ where: { email: String(email ?? '').trim() } }))

// POST /api/auth/register
router.post('/auth/register', asyncRoute(async (req, res) => {
  const { name, password, phone } = req.body
  const email = normEmail(req.body.email)
  if (!name || !email || !password) throw new HttpError(400, 'name, email and password are required')
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new HttpError(400, 'Please enter a valid email address')
  checkNewPassword(password)

  const existing = await findByEmail(email)
  if (existing) throw new HttpError(409, 'An account with this email already exists')

  const passwordHash = await bcrypt.hash(password, 10)
  const user = await prisma.user.create({
    data: { name, email, phone, passwordHash, role: 'customer' },
  })
  const token = signToken(user)
  res.status(201).json({ user: toPublicUser(user), token })
}))

// POST /api/auth/login
router.post('/auth/login', asyncRoute(async (req, res) => {
  const { email, password } = req.body
  if (!email || !password) throw new HttpError(400, 'email and password are required')

  const user = await findByEmail(email)
  // Staff must sign in through the admin login, which enforces two-step
  // login — otherwise this route would hand out a staff session without it
  if (!user || user.role !== 'customer') throw new HttpError(401, 'Invalid credentials')

  const valid = await bcrypt.compare(password, user.passwordHash)
  if (!valid) throw new HttpError(401, 'Invalid credentials')
  if (isDemoPassword(password)) throw new HttpError(403, 'Please reset your password using “Forgot password”.')
  // Only after the password checks out, so this never reveals to a stranger
  // whether an account exists
  if (!user.isActive) throw new HttpError(403, 'This account has been suspended. Please contact us for help.')

  const token = signToken(user)
  res.json({ user: toPublicUser(user), token })
}))

// Staff sign-in (with two-step login) lives in staffAuth.routes.js

// ─── Passwords ────────────────────────────────────────────────────────────────
const RESET_TTL_MS = 60 * 60 * 1000
const hashToken = (t) => crypto.createHash('sha256').update(String(t)).digest('hex')

// POST /api/auth/forgot-password  { email } — customers and staff.
// Always answers the same way, so it never reveals whether an account exists.
router.post('/auth/forgot-password', asyncRoute(async (req, res) => {
  const user = await findByEmail(req.body.email)
  if (user && user.isActive) {
    const token = crypto.randomBytes(32).toString('base64url')
    await prisma.user.update({
      where: { id: user.id },
      data: { resetTokenHash: hashToken(token), resetTokenExpires: new Date(Date.now() + RESET_TTL_MS) },
    })
    emails.passwordReset(user, siteUrl(`/reset-password?token=${token}`))
  }
  res.json({ ok: true, message: 'If an account exists for that email, we’ve sent a link to reset the password.' })
}))

// POST /api/auth/reset-password  { token, password } → { ok, staff }
router.post('/auth/reset-password', asyncRoute(async (req, res) => {
  const password = checkNewPassword(req.body.password)
  const token = String(req.body.token ?? '')
  const user = token ? await prisma.user.findFirst({ where: { resetTokenHash: hashToken(token) } }) : null
  if (!user || !user.resetTokenExpires || user.resetTokenExpires < new Date()) {
    throw new HttpError(400, 'This reset link has expired or was already used. Please ask for a new one.')
  }
  await prisma.user.update({
    where: { id: user.id },
    data: { passwordHash: await bcrypt.hash(password, 10), passwordChangedAt: new Date(), resetTokenHash: null, resetTokenExpires: null },
  })
  emails.passwordChanged(user)
  res.json({ ok: true, staff: ADMIN_ROLES.includes(user.role) })
}))

// POST /api/auth/change-password  { currentPassword, newPassword } → { user, token }
// Any signed-in account (staff use it from My account). Other devices are signed out.
router.post('/auth/change-password', requireAuth, asyncRoute(async (req, res) => {
  if (!(await bcrypt.compare(String(req.body.currentPassword ?? ''), req.user.passwordHash))) {
    throw new HttpError(401, 'Your current password is wrong')
  }
  const password = checkNewPassword(req.body.newPassword)
  const changedAt = new Date()
  const user = await prisma.user.update({
    where: { id: req.user.id },
    data: { passwordHash: await bcrypt.hash(password, 10), passwordChangedAt: changedAt, resetTokenHash: null, resetTokenExpires: null },
  })
  emails.passwordChanged(user)
  // A fresh sign-in for this device. JWT times are whole seconds, so wait until
  // the next second to be sure it counts as issued after the change.
  await new Promise((r) => setTimeout(r, 1000 - (changedAt.getTime() % 1000) + 20))
  res.json({ user: toPublicUser(user), token: signToken(user) })
}))

// PUT /api/account/profile  { name, phone } → user (email changes go through support)
router.put('/account/profile', requireAuth, asyncRoute(async (req, res) => {
  const name = String(req.body.name ?? '').trim().slice(0, 80)
  const phone = String(req.body.phone ?? '').trim().slice(0, 20)
  if (!name) throw new HttpError(400, 'Please enter your name')
  if (phone && !/^[0-9+\-\s]{10,15}$/.test(phone)) throw new HttpError(400, 'Please enter a valid phone number')
  const user = await prisma.user.update({ where: { id: req.user.id }, data: { name, phone: phone || null } })
  res.json({ ...toPublicUser(user), phone: user.phone })
}))

// GET /api/account/profile
router.get('/account/profile', requireAuth, asyncRoute(async (req, res) => {
  res.json({ ...toPublicUser(req.user), phone: req.user.phone })
}))

// ─── Saved addresses ──────────────────────────────────────────────────────────
const MAX_ADDRESSES = 8
function cleanSavedAddress(a, i) {
  const f = (k, max) => String(a?.[k] ?? '').trim().slice(0, max)
  const out = {
    id: /^[\w-]{1,40}$/.test(String(a?.id ?? '')) ? a.id : crypto.randomUUID(),
    label: f('label', 30) || 'Home',
    name: f('name', 80), phone: f('phone', 20), line1: f('line1', 200), city: f('city', 80), state: f('state', 60), pincode: f('pincode', 6),
    isDefault: !!a?.isDefault,
  }
  const n = `Address ${i + 1}`
  if (!out.name || !out.line1 || !out.city || !out.state) throw new HttpError(400, `${n}: please fill in name, address, city and state`)
  if (!/^[0-9+\-\s]{10,15}$/.test(out.phone)) throw new HttpError(400, `${n}: please enter a valid phone number`)
  if (!/^\d{6}$/.test(out.pincode)) throw new HttpError(400, `${n}: pincode must be 6 digits`)
  return out
}

// GET /api/account/addresses
router.get('/account/addresses', requireAuth, asyncRoute(async (req, res) => {
  res.json(Array.isArray(req.user.addresses) ? req.user.addresses : [])
}))

// PUT /api/account/addresses  [address…] — replaces the list; exactly one default
router.put('/account/addresses', requireAuth, asyncRoute(async (req, res) => {
  if (!Array.isArray(req.body)) throw new HttpError(400, 'Addresses must be a list')
  if (req.body.length > MAX_ADDRESSES) throw new HttpError(400, `You can save up to ${MAX_ADDRESSES} addresses`)
  const list = req.body.map(cleanSavedAddress)
  const def = Math.max(0, list.findIndex((a) => a.isDefault))
  list.forEach((a, i) => { a.isDefault = i === def })
  await prisma.user.update({ where: { id: req.user.id }, data: { addresses: list } })
  res.json(list)
}))

module.exports = router
