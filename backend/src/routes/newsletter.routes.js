const crypto = require('crypto')
const { Router } = require('express')
const prisma = require('../lib/prisma')
const { requireAdmin, requireRole } = require('../middleware/auth')
const { asyncRoute, HttpError } = require('../middleware/errorHandler')
const { logAudit } = require('../lib/audit')
const { toCsv } = require('../lib/csv')
const { CATALOG_WRITE_ROLES } = require('../lib/roles')
const emails = require('../lib/emails')
const { sendMail, isConfigured } = require('../lib/mailer')

const router = Router()

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

// Same in-memory throttle as the contact form: 5 sign-ups per IP per 10 minutes
const recent = new Map()
function throttled(ip) {
  const now = Date.now()
  const hits = (recent.get(ip) ?? []).filter((t) => now - t < 10 * 60 * 1000)
  if (hits.length >= 5) return true
  hits.push(now)
  recent.set(ip, hits)
  return false
}

// POST /api/newsletter  { email, website? } — signing up twice is not an error
router.post('/newsletter', asyncRoute(async (req, res) => {
  // Honeypot, as on the contact form: pretend it worked
  if (req.body.website) return res.status(201).json({ ok: true })
  if (throttled(req.ip)) throw new HttpError(429, 'Too many attempts — please try again in a few minutes')

  const email = String(req.body.email ?? '').trim().toLowerCase().slice(0, 120)
  if (!EMAIL.test(email)) throw new HttpError(400, 'Please enter a valid email address')

  await prisma.newsletterSubscriber.upsert({ where: { email }, create: { email }, update: {} })
  res.status(201).json({ ok: true })
}))

// GET /api/admin/newsletter — newest first
router.get('/admin/newsletter', requireAdmin, asyncRoute(async (req, res) => {
  res.json(await prisma.newsletterSubscriber.findMany({ orderBy: { createdAt: 'desc' }, take: 5000 }))
}))

// GET /api/admin/newsletter/export.csv — declared before /:id
router.get('/admin/newsletter/export.csv', requireAdmin, asyncRoute(async (req, res) => {
  const subs = await prisma.newsletterSubscriber.findMany({ orderBy: { createdAt: 'desc' } })
  const csv = toCsv(['Email', 'Signed up', 'Source'], subs.map((s) => [s.email, s.createdAt.toISOString(), s.source]))
  await logAudit({ actor: req.user, action: 'newsletter.export', entityType: 'NewsletterSubscriber', summary: `Exported ${subs.length} newsletter subscribers` })
  res.setHeader('Content-Type', 'text/csv; charset=utf-8')
  res.setHeader('Content-Disposition', `attachment; filename="foldx-subscribers-${new Date().toISOString().slice(0, 10)}.csv"`)
  res.send(csv)
}))

// DELETE /api/admin/newsletter/:id — e.g. when someone asks to be removed
router.delete('/admin/newsletter/:id', requireRole(...CATALOG_WRITE_ROLES), asyncRoute(async (req, res) => {
  const sub = await prisma.newsletterSubscriber.findUnique({ where: { id: req.params.id } })
  if (!sub) throw new HttpError(404, 'Subscriber not found')
  await prisma.newsletterSubscriber.delete({ where: { id: sub.id } })
  await logAudit({ actor: req.user, action: 'newsletter.delete', entityType: 'NewsletterSubscriber', entityId: sub.id, summary: `Removed newsletter subscriber ${sub.email}` })
  res.status(204).end()
}))

// ─── Sending ──────────────────────────────────────────────────────────────────
// Unsubscribe links carry an HMAC of the address, so they need no stored token
// and can't be forged for someone else's email.
const unsubToken = (email) => crypto.createHmac('sha256', `${process.env.JWT_SECRET}:unsubscribe`).update(email).digest('base64url').slice(0, 32)
function apiBase() {
  return (process.env.PUBLIC_URL || `http://localhost:${process.env.PORT || 4000}`).replace(/\/$/, '')
}
const unsubscribeUrl = (email) => `${apiBase()}/api/newsletter/unsubscribe?e=${encodeURIComponent(email)}&t=${unsubToken(email)}`

// Same lightweight markdown as content pages: paragraphs, - lists, **bold**, [text](https://…)
function renderBody(md) {
  const inline = (t) => emails.esc(t)
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+|\/[^)\s]*)\)/g, (m, text, href) =>
      `<a href="${href.startsWith('/') ? `${(process.env.SITE_URL || '').replace(/\/$/, '')}${href}` : href}" style="color:#2C1810">${text}</a>`)
  return String(md).split(/\n\s*\n/).map((block) => {
    const lines = block.split('\n').map((l) => l.trim()).filter(Boolean)
    if (lines.length && lines.every((l) => /^[-*]\s+/.test(l))) {
      return `<ul style="padding-left:20px">${lines.map((l) => `<li>${inline(l.replace(/^[-*]\s+/, ''))}</li>`).join('')}</ul>`
    }
    return lines.length ? `<p>${lines.map(inline).join('<br>')}</p>` : ''
  }).join('')
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

// POST /api/admin/newsletter/send  { subject, body, test? }
// test → only to the signed-in staff member. Otherwise every subscriber, one
// at a time (Gmail allows ~500 emails a day; bigger lists need a mail service).
router.post('/admin/newsletter/send', requireRole(...CATALOG_WRITE_ROLES), asyncRoute(async (req, res) => {
  const subject = String(req.body.subject ?? '').trim().slice(0, 150)
  const body = String(req.body.body ?? '').trim().slice(0, 20000)
  if (!subject || !body) throw new HttpError(400, 'Write a subject and a message')
  const st = await emails.store()
  const bodyHtml = renderBody(body)

  if (req.body.test) {
    emails.newsletter(st, { to: req.user.email, subject: `[Test] ${subject}`, bodyHtml, unsubscribeUrl: unsubscribeUrl(req.user.email) })
    return res.json({ ok: true, test: true, sentTo: req.user.email, live: isConfigured() })
  }

  const subs = await prisma.newsletterSubscriber.findMany({ select: { email: true } })
  if (!subs.length) throw new HttpError(409, 'There are no subscribers yet')
  if (subs.length > 450 && (process.env.SMTP_HOST || 'smtp.gmail.com').includes('gmail')) {
    throw new HttpError(409, `You have ${subs.length} subscribers — more than Gmail sends in a day. Use a mail service (e.g. Amazon SES, Brevo) for SMTP first.`)
  }
  const campaign = await prisma.newsletterCampaign.create({ data: { subject, body, sentCount: 0, sentBy: req.user.name } })
  await logAudit({ actor: req.user, action: 'newsletter.send', entityType: 'NewsletterCampaign', entityId: campaign.id, summary: `Sent newsletter "${subject}" to ${subs.length} subscribers` })
  res.json({ ok: true, campaignId: campaign.id, recipients: subs.length, live: isConfigured() })

  // After the response: send in sequence, counting successes
  setImmediate(async () => {
    let sent = 0
    for (const { email } of subs) {
      const url = unsubscribeUrl(email)
      const ok = await sendMail({
        to: email,
        subject,
        headers: { 'List-Unsubscribe': `<${url}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' },
        html: emails.layout(st, {
          heading: subject,
          body: bodyHtml,
          footerNote: `You’re receiving this because you signed up for ${emails.esc(st.name)} news. <a href="${emails.esc(url)}" style="color:#8B6355">Unsubscribe</a>.`,
        }),
      })
      if (ok) sent++
      await sleep(isConfigured() ? 400 : 0)
    }
    await prisma.newsletterCampaign.update({ where: { id: campaign.id }, data: { sentCount: sent } }).catch(() => {})
  })
}))

// GET /api/admin/newsletter/campaigns — newest first
router.get('/admin/newsletter/campaigns', requireAdmin, asyncRoute(async (req, res) => {
  res.json(await prisma.newsletterCampaign.findMany({ orderBy: { createdAt: 'desc' }, take: 50 }))
}))

// GET  /api/newsletter/unsubscribe?e=&t= — the link in every newsletter (shows a page)
// POST /api/newsletter/unsubscribe?e=&t= — one-click unsubscribe from mail apps
async function unsubscribe(req) {
  const email = String(req.query.e ?? '').trim().toLowerCase()
  const given = String(req.query.t ?? '')
  const expected = unsubToken(email)
  const valid = email && given.length === expected.length && crypto.timingSafeEqual(Buffer.from(given), Buffer.from(expected))
  if (valid) await prisma.newsletterSubscriber.deleteMany({ where: { email } })
  return valid
}
router.get('/newsletter/unsubscribe', asyncRoute(async (req, res) => {
  const ok = await unsubscribe(req)
  const st = await emails.store()
  res.status(ok ? 200 : 400).type('html').send(emails.layout(st, {
    heading: ok ? 'You’re unsubscribed' : 'This link isn’t valid',
    body: ok
      ? `<p>${emails.esc(String(req.query.e))} won’t receive ${emails.esc(st.name)} newsletters any more. Order and delivery emails are not affected.</p>`
      : '<p>Please use the unsubscribe link from the most recent newsletter, or reply to it and we’ll remove you.</p>',
  }))
}))
router.post('/newsletter/unsubscribe', asyncRoute(async (req, res) => {
  res.status((await unsubscribe(req)) ? 200 : 400).json({ ok: true })
}))

module.exports = router
