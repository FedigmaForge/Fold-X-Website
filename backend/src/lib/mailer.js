const nodemailer = require('nodemailer')

// Outgoing email through the store's SMTP account (Gmail by default — see
// backend/.env.example). Without SMTP_PASS, emails are printed to the console
// instead, so every flow can be tried locally. Sending never throws: a failed
// email is logged and the order / reset / etc. carries on.

let transporter = null
function getTransporter() {
  if (!process.env.SMTP_PASS) return null
  if (!transporter) {
    const port = Number(process.env.SMTP_PORT || 465)
    transporter = nodemailer.createTransport({
      host: process.env.SMTP_HOST || 'smtp.gmail.com',
      port,
      secure: port === 465,
      auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
    })
  }
  return transporter
}

const isConfigured = () => !!process.env.SMTP_PASS

// Where links in emails point: the storefront
function siteUrl(path = '') {
  const base = (process.env.SITE_URL || (process.env.CORS_ORIGIN || 'http://localhost:5173').split(',')[0]).trim().replace(/\/$/, '')
  return `${base}${path}`
}

const htmlToText = (html) => html
  .replace(/<(br|\/p|\/tr|\/h[1-6]|\/li)[^>]*>/gi, '\n')
  .replace(/<a [^>]*href="([^"]+)"[^>]*>([^<]*)<\/a>/gi, '$2 ($1)')
  .replace(/<[^>]+>/g, '')
  .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&#8377;|₹/g, '₹')
  .replace(/\n{3,}/g, '\n\n')
  .trim()

// → true if sent (or printed in dev), false on failure
async function sendMail({ to, subject, html, replyTo, headers }) {
  if (!to) return false
  const from = process.env.MAIL_FROM || `FoldX <${process.env.SMTP_USER || 'no-reply@foldx.local'}>`
  const t = getTransporter()
  if (!t) {
    console.log(`\n[mail · not sent, SMTP_PASS is empty] To: ${to}\nSubject: ${subject}\n${htmlToText(html).slice(0, 1500)}\n`)
    return true
  }
  try {
    await t.sendMail({ from, to, subject, html, text: htmlToText(html), ...(replyTo && { replyTo }), ...(headers && { headers }) })
    return true
  } catch (err) {
    console.error(`[mail] sending "${subject}" to ${to} failed: ${err.message}`)
    return false
  }
}

// Fire-and-forget for request handlers: the response doesn't wait for SMTP
const sendLater = (message) => setImmediate(() => { sendMail(message).catch(() => {}) })

module.exports = { sendMail, sendLater, siteUrl, isConfigured }
