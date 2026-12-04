const helmet = require('helmet')
const { rateLimit, ipKeyGenerator } = require('express-rate-limit')

// Security headers. The API only returns JSON and uploaded media, so the
// strict defaults fit; images/videos must stay loadable from the storefront's
// own origin (a different port in development), hence cross-origin resources.
const securityHeaders = helmet({
  crossOriginResourcePolicy: { policy: 'cross-origin' },
  contentSecurityPolicy: { directives: { defaultSrc: ["'none'"], mediaSrc: ["'self'"], imgSrc: ["'self'"], styleSrc: ["'unsafe-inline'"], frameAncestors: ["'none'"] } },
})

const tooMany = (message) => (req, res) => res.status(429).json({ error: message })
const emailOf = (req) => String(req.body?.email ?? '').trim().toLowerCase()

// Password guessing: per network address (any account) and per account (any
// address). Only failed attempts count, so a person who signs in normally is
// never slowed down. In-memory, i.e. per server process.
const FIFTEEN_MIN = 15 * 60 * 1000
const loginByIp = rateLimit({
  windowMs: FIFTEEN_MIN,
  limit: 20,
  skipSuccessfulRequests: true,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  handler: tooMany('Too many sign-in attempts from your network. Please wait 15 minutes and try again.'),
})
const loginByAccount = rateLimit({
  windowMs: FIFTEEN_MIN,
  limit: 8,
  skipSuccessfulRequests: true,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  keyGenerator: (req) => `acct:${emailOf(req) || ipKeyGenerator(req.ip)}`,
  handler: tooMany('Too many wrong passwords for this account. Please wait 15 minutes, or reset your password.'),
})
const loginLimit = [loginByIp, loginByAccount]

// Two-step login codes are already limited per challenge; this caps the rate overall
const twoFactorLimit = rateLimit({
  windowMs: FIFTEEN_MIN, limit: 30, skipSuccessfulRequests: true, standardHeaders: 'draft-7', legacyHeaders: false,
  handler: tooMany('Too many attempts. Please wait 15 minutes and sign in again.'),
})

// Account creation and password-reset emails
const signupLimit = rateLimit({
  windowMs: 60 * 60 * 1000, limit: 10, standardHeaders: 'draft-7', legacyHeaders: false,
  handler: tooMany('Too many requests from your network. Please try again in an hour.'),
})
const resetLimit = rateLimit({
  windowMs: 60 * 60 * 1000, limit: 5, standardHeaders: 'draft-7', legacyHeaders: false,
  keyGenerator: (req) => `reset:${ipKeyGenerator(req.ip)}`,
  handler: tooMany('Too many reset requests. Please try again in an hour.'),
})

// Public form-like endpoints (newsletter, cart save)
const formLimit = rateLimit({
  windowMs: FIFTEEN_MIN, limit: 30, standardHeaders: 'draft-7', legacyHeaders: false,
  handler: tooMany('Too many requests. Please try again in a few minutes.'),
})

module.exports = { securityHeaders, loginLimit, twoFactorLimit, signupLimit, resetLimit, formLimit }
