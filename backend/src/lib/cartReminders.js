const crypto = require('crypto')
const prisma = require('./prisma')
const { isProductVisible } = require('./visibility')
const { siteUrl } = require('./mailer')
const emails = require('./emails')

// Automatic abandoned-cart emails.
//
//   shopper reaches checkout with an email → AbandonedCart saved (carts.routes.js)
//   … leaves without paying …
//   + cartReminder1Hours  → email 1: "You left something behind" + link to refill the bag
//   + cartReminder2Hours  → email 2 (last), with Settings.cartReminderCode if set
//
// Never sent when: the cart was recovered, that email placed an order since,
// the customer is blocked or asked to stop, nothing in the bag is still for
// sale, or staff reminded them by hand in the last 12 hours. Each cart is
// claimed with a conditional update before sending, so two servers can't
// both email the same shopper.

const HOUR = 60 * 60 * 1000
const MAX_AGE_HOURS = [7 * 24, 14 * 24] // don't email about carts older than this (e.g. right after switching on)
const MANUAL_GAP = 12 * HOUR
const BATCH = 50

const stopToken = (email) => crypto.createHmac('sha256', `${process.env.JWT_SECRET}:cart-reminders`).update(email).digest('base64url').slice(0, 32)
function apiBase() {
  return (process.env.PUBLIC_URL || `http://localhost:${process.env.PORT || 4000}`).replace(/\/$/, '')
}
const stopUrl = (email) => `${apiBase()}/api/carts/reminders/stop?e=${encodeURIComponent(email)}&t=${stopToken(email)}`

function validStopLink(email, token) {
  const expected = stopToken(email)
  const given = String(token ?? '')
  return !!email && given.length === expected.length && crypto.timingSafeEqual(Buffer.from(given), Buffer.from(expected))
}

// Bag lines that can still be bought, with today's name, price and photo
async function currentItems(cart) {
  const out = []
  for (const line of Array.isArray(cart.items) ? cart.items : []) {
    const product = await prisma.product.findUnique({ where: { id: line.productId }, include: { variants: { where: { isActive: true } } } })
    if (!isProductVisible(product)) continue
    const variant = line.variantId ? product.variants.find((v) => v.id === line.variantId) : null
    if (product.variants.length && !variant) continue
    const stock = variant ? variant.stock : product.stock
    if (stock <= 0) continue
    out.push({ name: product.name, slug: product.slug, price: product.price, image: product.images?.[0] ?? null, variant: line.variant, quantity: line.quantity })
  }
  return out
}

// The offer code, only while it's still usable
async function usableCode(code) {
  const wanted = String(code ?? '').trim().toUpperCase()
  if (!wanted) return null
  const c = await prisma.coupon.findUnique({ where: { code: wanted } }).catch(() => null)
  const now = new Date()
  if (!c || !c.isActive || c.isAutomatic) return null
  if ((c.startsAt && c.startsAt > now) || (c.endsAt && c.endsAt < now)) return null
  if (c.usageLimit != null && c.usedCount >= c.usageLimit) return null
  return c
}

// One pass: finds due carts and emails them. Returns { checked, sent, skipped }.
async function runCartReminders(now = new Date()) {
  const settings = await prisma.settings.findUnique({ where: { id: 1 } })
  const result = { checked: 0, sent: 0, skipped: 0 }
  if (!settings?.cartRemindersEnabled) return result

  const steps = [settings.cartReminder1Hours, settings.cartReminder2Hours]
  for (let step = 0; step < 2; step++) {
    const delayH = Number(steps[step])
    if (!(delayH > 0)) continue
    const due = await prisma.abandonedCart.findMany({
      where: {
        recoveredAt: null,
        autoReminders: step,
        lastActivityAt: { lte: new Date(now - delayH * HOUR), gte: new Date(now - MAX_AGE_HOURS[step] * HOUR) },
      },
      orderBy: { lastActivityAt: 'asc' },
      take: BATCH,
    })
    for (const cart of due) {
      result.checked++
      // A recent manual reminder: wait for the next pass
      if (cart.remindedAt && now - cart.remindedAt < MANUAL_GAP) { result.skipped++; continue }

      // Claim it (only one server/pass gets count === 1)
      const { count } = await prisma.abandonedCart.updateMany({
        where: { id: cart.id, autoReminders: step, recoveredAt: null },
        data: { autoReminders: step + 1 },
      })
      if (!count) continue

      const email = cart.email.toLowerCase()
      const [profile, laterOrder] = await Promise.all([
        prisma.customerProfile.findUnique({ where: { email } }),
        prisma.order.findFirst({ where: { customerEmail: email, createdAt: { gte: cart.lastActivityAt } }, select: { id: true } }),
      ])
      if (profile?.isBlocked || profile?.cartRemindersOff || laterOrder) { result.skipped++; continue }

      const items = await currentItems(cart)
      if (!items.length) { result.skipped++; continue }

      const last = step === 1 || !(Number(steps[1]) > 0)
      const coupon = step === 1 ? await usableCode(settings.cartReminderCode) : null
      const link = siteUrl(`/cart/recover/${cart.token}${coupon ? `?code=${encodeURIComponent(coupon.code)}` : ''}`)
      await emails.cartReminder({ cart, items, link, stopUrl: stopUrl(email), step: step + 1, last, coupon })
      await prisma.abandonedCart.update({ where: { id: cart.id }, data: { remindedAt: new Date(), reminderCount: { increment: 1 } } })
      result.sent++
    }
  }
  return result
}

// Runs every 10 minutes in the API process (first pass a minute after start).
// Set CART_REMINDERS=off on extra server instances if you run several.
let timer = null
function startCartReminderScheduler() {
  if (timer || process.env.CART_REMINDERS === 'off') return
  const tick = () => runCartReminders()
    .then((r) => { if (r.sent) console.log(`[cart reminders] sent ${r.sent} (checked ${r.checked}, skipped ${r.skipped})`) })
    .catch((err) => console.error(`[cart reminders] ${err.message}`))
  setTimeout(tick, 60 * 1000).unref()
  timer = setInterval(tick, 10 * 60 * 1000)
  timer.unref()
}

module.exports = { runCartReminders, startCartReminderScheduler, validStopLink, stopUrl }
