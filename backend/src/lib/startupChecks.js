// Refuses to start a production server with settings that would make it unsafe,
// and warns about anything that only matters on a real deployment.
const DEMO_PASSWORDS = ['admin123', 'password123']

function checkEnvironment() {
  const prod = process.env.NODE_ENV === 'production'
  const problems = []
  const warnings = []
  const secret = process.env.JWT_SECRET || ''
  if (secret.length < 32) problems.push('JWT_SECRET must be a random string of at least 32 characters')
  if (!process.env.DATABASE_URL) problems.push('DATABASE_URL is not set')
  if (prod && !process.env.CORS_ORIGIN) problems.push('CORS_ORIGIN must list your site address(es) in production')
  if (prod && !process.env.PUBLIC_URL) warnings.push('PUBLIC_URL is not set — uploaded image/video links will use the request host')
  if (!process.env.RAZORPAY_KEY_ID || !process.env.RAZORPAY_KEY_SECRET) warnings.push('Razorpay keys missing — online payments are unavailable (test mode in development)')
  if (!process.env.SMTP_PASS) warnings.push('SMTP_PASS missing — emails are printed to the console instead of being sent')
  if (!process.env.SHIPROCKET_EMAIL) warnings.push('Shiprocket login missing — delivery booking runs in test mode (off in production)')

  for (const w of warnings) console.warn(`[startup] ${w}`)
  if (problems.length) {
    for (const p of problems) console.error(`[startup] ${p}`)
    if (prod) {
      console.error('[startup] Refusing to start in production until these are fixed.')
      process.exit(1)
    }
  }
}

// Demo accounts from the seed data share these passwords. On a production
// server they must never work, even if the demo accounts were left in place.
const isDemoPassword = (password) => process.env.NODE_ENV === 'production' && DEMO_PASSWORDS.includes(String(password))

module.exports = { checkEnvironment, isDemoPassword }
