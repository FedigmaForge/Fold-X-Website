const express = require('express')
const cors = require('cors')
const morgan = require('morgan')

const { notFoundHandler, errorHandler } = require('./middleware/errorHandler')
const { UPLOAD_DIR } = require('./middleware/upload')
const { securityHeaders, loginLimit, twoFactorLimit, signupLimit, resetLimit, formLimit } = require('./middleware/security')

const authRoutes = require('./routes/auth.routes')
const productsCsvRoutes = require('./routes/productsCsv.routes')
const productRoutes = require('./routes/products.routes')
const categoryRoutes = require('./routes/categories.routes')
const bannerRoutes = require('./routes/banners.routes')
const orderRoutes = require('./routes/orders.routes')
const paymentRoutes = require('./routes/payments.routes')
const customerRoutes = require('./routes/customers.routes')
const reviewRoutes = require('./routes/reviews.routes')
const analyticsRoutes = require('./routes/analytics.routes')
const settingsRoutes = require('./routes/settings.routes')
const uploadRoutes = require('./routes/upload.routes')
const adminDataRoutes = require('./routes/adminData.routes')
const staffRoutes = require('./routes/staff.routes')
const auditLogRoutes = require('./routes/auditLog.routes')
const siteContentRoutes = require('./routes/siteContent.routes')
const reportsRoutes = require('./routes/reports.routes')
const pagesRoutes = require('./routes/pages.routes')
const { router: supportRoutes } = require('./routes/support.routes')
const couponsRoutes = require('./routes/coupons.routes')
const staffAuthRoutes = require('./routes/staffAuth.routes')
const financeRoutes = require('./routes/finance.routes')
const cartsRoutes = require('./routes/carts.routes')
const collectionsRoutes = require('./routes/collections.routes')
const newsletterRoutes = require('./routes/newsletter.routes')
const shippingRoutes = require('./routes/shipping.routes')
const seoRoutes = require('./routes/seo.routes')

const app = express()
app.disable('x-powered-by')
// Behind nginx/a load balancer, req.ip must be the visitor's address (rate limits
// are per address). Trust only local/private proxies unless TRUST_PROXY says otherwise.
app.set('trust proxy', process.env.TRUST_PROXY || 'loopback, uniquelocal')
app.use(securityHeaders)

// Vite auto-picks the next free port when 5173 is taken, so in addition to the
// explicit CORS_ORIGIN list, allow any http://localhost:<port> origin — this
// only affects local dev convenience, not production (set CORS_ORIGIN there).
const allowedOrigins = (process.env.CORS_ORIGIN || 'http://localhost:5173').split(',').map((s) => s.trim())
app.use(cors({
  origin: (origin, callback) => {
    if (!origin) return callback(null, true)
    if (allowedOrigins.includes(origin) || /^http:\/\/localhost:\d+$/.test(origin)) {
      return callback(null, true)
    }
    callback(new Error('Not allowed by CORS'))
  },
}))
app.use(morgan('dev'))
app.use(express.json({ limit: '2mb' }))
app.use('/uploads', express.static(UPLOAD_DIR))

app.get('/api/health', (req, res) => res.json({ ok: true }))

// Brute-force and spam limits on the public sign-in / sign-up / form endpoints
app.use(['/api/auth/login', '/api/admin/auth/login'], loginLimit)
app.use(['/api/admin/auth/2fa', '/api/admin/auth/2fa/setup', '/api/admin/auth/2fa/enable'], twoFactorLimit)
app.use('/api/auth/register', signupLimit)
app.use(['/api/auth/forgot-password', '/api/auth/reset-password'], resetLimit)
app.use(['/api/newsletter', '/api/carts/checkout', '/api/carts/reminders/stop'], formLimit)

app.use('/api', authRoutes)
app.use('/api', productsCsvRoutes) // before productRoutes: /admin/products/export.csv vs /:id
app.use('/api', productRoutes)
app.use('/api', categoryRoutes)
app.use('/api', bannerRoutes)
app.use('/api', orderRoutes)
app.use('/api', paymentRoutes)
app.use('/api', customerRoutes)
app.use('/api', reviewRoutes)
app.use('/api', analyticsRoutes)
app.use('/api', settingsRoutes)
app.use('/api', uploadRoutes)
app.use('/api', adminDataRoutes)
app.use('/api', staffRoutes)
app.use('/api', auditLogRoutes)
app.use('/api', siteContentRoutes)
app.use('/api', reportsRoutes)
app.use('/api', pagesRoutes)
app.use('/api', supportRoutes)
app.use('/api', couponsRoutes)
app.use('/api', staffAuthRoutes)
app.use('/api', financeRoutes)
app.use('/api', cartsRoutes)
app.use('/api', collectionsRoutes)
app.use('/api', newsletterRoutes)
app.use('/api', shippingRoutes)
app.use('/api', seoRoutes)

app.use(notFoundHandler)
app.use(errorHandler)

module.exports = app
