const prisma = require('./prisma')
const { sendLater, siteUrl } = require('./mailer')

// Customer and owner emails. Each function builds the message and hands it to
// the mailer without waiting; none of them throw.

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
const money = (n) => `₹${Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`
const shortId = (id) => String(id).slice(-8).toUpperCase()

async function store() {
  const s = await prisma.settings.findUnique({ where: { id: 1 } }).catch(() => null)
  return {
    name: s?.storeName || 'FoldX',
    email: s?.supportEmail || process.env.SMTP_USER || '',
    phone: s?.supportPhone || '',
    address: s?.address || '',
    returnDays: s?.returnWindowDays ?? 10,
    freeOver: s?.freeShippingThreshold ?? 999,
  }
}

// Branded wrapper: simple tables + inline styles, which every mail app renders
function layout(st, { heading, body, button, footerNote }) {
  const btn = button
    ? `<p style="margin:28px 0"><a href="${esc(button.href)}" style="background:#2C1810;color:#FAF7F4;text-decoration:none;padding:12px 26px;font-size:13px;letter-spacing:.12em;text-transform:uppercase;display:inline-block">${esc(button.label)}</a></p>`
    : ''
  return `<!doctype html><html><body style="margin:0;background:#FAF7F4;font-family:Helvetica,Arial,sans-serif;color:#2C1810">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#FAF7F4"><tr><td align="center" style="padding:28px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#ffffff;border:1px solid #E8DDD4">
<tr><td style="padding:26px 32px;border-bottom:1px solid #E8DDD4;text-align:center;font-family:Georgia,serif;font-size:26px;letter-spacing:.3em">${esc(st.name.toUpperCase())}</td></tr>
<tr><td style="padding:30px 32px;font-size:15px;line-height:1.6">
<h1 style="font-family:Georgia,serif;font-weight:normal;font-size:24px;margin:0 0 16px">${esc(heading)}</h1>
${body}${btn}
</td></tr>
<tr><td style="padding:20px 32px;border-top:1px solid #E8DDD4;font-size:12px;color:#8B6355;line-height:1.6">
${footerNote ? `${footerNote}<br><br>` : ''}Questions? Reply to this email${st.phone ? ` or call ${esc(st.phone)}` : ''}.<br>${esc(st.name)}${st.address ? ` · ${esc(st.address)}` : ''}
</td></tr></table></td></tr></table></body></html>`
}

function itemsTable(order) {
  const rows = (order.items ?? []).map((i) => {
    const p = i.productSnapshot ?? i.product ?? {}
    const variant = [p.variant, p.customLeather && `${p.customLeather} (custom leather)`].filter(Boolean).join(' · ')
    return `<tr><td style="padding:8px 0;border-bottom:1px solid #F0EBE3">${esc(p.name)}${variant ? `<br><span style="font-size:12px;color:#8B6355">${esc(variant)}</span>` : ''}</td>
<td style="padding:8px 0;border-bottom:1px solid #F0EBE3;text-align:center;white-space:nowrap">× ${i.quantity}</td>
<td style="padding:8px 0;border-bottom:1px solid #F0EBE3;text-align:right;white-space:nowrap">${money((p.price ?? 0) * i.quantity)}</td></tr>`
  }).join('')
  const line = (label, value, bold) => `<tr><td colspan="2" style="padding:4px 0;${bold ? 'font-weight:bold' : 'color:#8B6355'}">${label}</td><td style="padding:4px 0;text-align:right;${bold ? 'font-weight:bold' : ''}">${value}</td></tr>`
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="font-size:14px;margin:18px 0">${rows}
${line('Subtotal', money(order.subtotal))}
${order.discount ? line(`Discount${order.discountCode ? ` (${esc(order.discountCode)})` : ''}`, `− ${money(order.discount)}`) : ''}
${line('Delivery', order.shipping ? money(order.shipping) : 'Free')}
${order.giftWrapFee ? line('Gift wrap', money(order.giftWrapFee)) : ''}
${order.codFee ? line('Cash on delivery fee', money(order.codFee)) : ''}
${line('Total', money(order.total), true)}</table>`
}

function addressBlock(order) {
  const a = order.address ?? {}
  return `<p style="font-size:14px;color:#5C3D2E;margin:0">${esc(a.name)}<br>${esc(a.line1)}<br>${esc(a.city)}, ${esc(a.state)} ${esc(a.pincode)}<br>${esc(a.phone)}</p>`
}

const orderLink = (order) => siteUrl(order.userId ? '/account' : `/order-confirmation/${order.id}`)

// ─── Orders ───────────────────────────────────────────────────────────────────

async function orderPlaced(order) {
  const st = await store()
  const cod = order.paymentMethod === 'cod'
  sendLater({
    to: order.customerEmail,
    subject: `Order confirmed — #${shortId(order.id)}`,
    html: layout(st, {
      heading: `Thank you, ${order.customerName.split(' ')[0]}`,
      body: `<p>${cod
        ? `We've received your cash-on-delivery order. <strong>We'll call you on ${esc(order.address?.phone)} to confirm it</strong> before we pack it — please keep ${money(order.total)} ready for delivery.`
        : 'Your payment was received and your order is confirmed. We’ll email you again when it ships.'}</p>
<p style="font-size:13px;color:#8B6355">Order #${shortId(order.id)} · ${new Date(order.createdAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' })}</p>
${itemsTable(order)}<p style="font-size:13px;margin:18px 0 6px;color:#8B6355">Delivering to</p>${addressBlock(order)}
${order.giftWrap ? `<p style="font-size:14px">🎁 Gift wrapped${order.giftNote ? ` with your note: “${esc(order.giftNote)}”` : ''}</p>` : ''}`,
      button: { label: 'View your order', href: orderLink(order) },
    }),
  })
}

// To the store owner (Settings → support email, or OWNER_EMAIL)
async function newOrderAlert(order) {
  const st = await store()
  const to = process.env.OWNER_EMAIL || st.email
  if (!to) return
  sendLater({
    to,
    subject: `New ${order.paymentMethod === 'cod' ? 'COD ' : ''}order #${shortId(order.id)} — ${money(order.total)}`,
    html: layout(st, {
      heading: 'New order',
      body: `<p><strong>${esc(order.customerName)}</strong> (${esc(order.customerEmail)}) placed an order for <strong>${money(order.total)}</strong>${order.paymentMethod === 'cod' ? ' — <strong>cash on delivery: confirm it with the customer before packing</strong>' : ', paid online'}.</p>${itemsTable(order)}${addressBlock(order)}`,
      button: { label: 'Open in admin', href: siteUrl(`/admin/orders/${order.id}`) },
    }),
  })
}

async function orderStatusChanged(order, status) {
  const st = await store()
  const first = order.customerName.split(' ')[0]
  const tracking = order.trackingUrl || null
  const messages = {
    shipped: {
      subject: `Your order #${shortId(order.id)} is on its way`,
      heading: 'Your order has shipped',
      body: `<p>Good news, ${esc(first)} — your FoldX order is with the courier.</p>
${order.courier || order.trackingNumber ? `<p style="font-size:14px">${order.courier ? `Courier: <strong>${esc(order.courier)}</strong><br>` : ''}${order.trackingNumber ? `Tracking number: <strong>${esc(order.trackingNumber)}</strong>` : ''}</p>` : ''}
${order.expectedDelivery ? `<p>Expected by <strong>${new Date(order.expectedDelivery).toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' })}</strong>.</p>` : ''}`,
      button: { label: tracking ? 'Track your parcel' : 'View your order', href: tracking || orderLink(order) },
    },
    delivered: {
      subject: `Delivered — order #${shortId(order.id)}`,
      heading: 'Your order was delivered',
      body: `<p>We hope you love it, ${esc(first)}. Full-grain leather softens and deepens in colour with use — the care guide on the product page will keep it looking its best.</p>
<p style="font-size:14px">Something not right? You can request a return within ${st.returnDays} days from your account.</p>`,
      button: { label: 'Leave a review', href: orderLink(order) },
    },
    cancelled: {
      subject: `Order #${shortId(order.id)} cancelled`,
      heading: 'Your order was cancelled',
      body: `<p>Your order #${shortId(order.id)} has been cancelled.${order.paymentStatus === 'paid' || order.paymentStatus === 'partially_refunded' ? ' If you paid online, we’ll email you when the refund is on its way.' : ''}</p><p style="font-size:14px">If you didn’t expect this, just reply and we’ll help.</p>`,
    },
  }
  const m = messages[status]
  if (!m) return
  sendLater({ to: order.customerEmail, subject: m.subject, html: layout(st, { heading: m.heading, body: m.body, button: m.button }) })
}

async function refundIssued(order, amount) {
  const st = await store()
  const cod = order.paymentMethod === 'cod'
  sendLater({
    to: order.customerEmail,
    subject: `Refund of ${money(amount)} for order #${shortId(order.id)}`,
    html: layout(st, {
      heading: 'Your refund is on its way',
      body: `<p>We've refunded <strong>${money(amount)}</strong> for order #${shortId(order.id)}.</p>
<p style="font-size:14px">${cod
        ? 'As this was a cash-on-delivery order, we’ll send it by UPI or bank transfer — we’ll contact you for the details if we don’t have them.'
        : 'It goes back to your original payment method. Depending on your bank, it can take 5–7 working days to show.'}</p>`,
    }),
  })
}

async function returnUpdated(returnRequest, order, status, note) {
  const st = await store()
  const items = (returnRequest.items ?? []).map((i) => `${esc(i.name)} × ${i.quantity}`).join(', ')
  const text = {
    approved: ['Your return is approved', `<p>Your return of ${items} is approved. We'll be in touch with how to send it back. Please pack it with its tags, dust bag and original packaging.</p>`],
    rejected: ['About your return request', `<p>We're sorry — we can't accept the return of ${items}.</p>`],
    received: ['We’ve received your return', `<p>Your returned ${items} reached us. Once it passes inspection we'll process your refund and email you.</p>`],
  }[status]
  if (!text) return
  sendLater({
    to: order.customerEmail,
    subject: `${text[0]} — order #${shortId(order.id)}`,
    html: layout(st, { heading: text[0], body: `${text[1]}${note ? `<p style="font-size:14px;background:#FAF7F4;padding:12px 14px">${esc(note)}</p>` : ''}`, button: { label: 'View your order', href: orderLink(order) } }),
  })
}

// ─── Accounts ─────────────────────────────────────────────────────────────────

async function passwordReset(user, link) {
  const st = await store()
  sendLater({
    to: user.email,
    subject: `Reset your ${st.name} password`,
    html: layout(st, {
      heading: 'Reset your password',
      body: `<p>Hi ${esc(user.name.split(' ')[0])}, we received a request to reset your password. The link works once, for the next hour.</p>`,
      button: { label: 'Choose a new password', href: link },
      footerNote: 'If you didn’t ask for this, you can ignore this email — your password won’t change.',
    }),
  })
}

async function passwordChanged(user) {
  const st = await store()
  sendLater({
    to: user.email,
    subject: `Your ${st.name} password was changed`,
    html: layout(st, {
      heading: 'Your password was changed',
      body: '<p>The password for your account was just changed, and you were signed out on other devices.</p><p style="font-size:14px">If this wasn’t you, reset your password straight away and reply to this email.</p>',
    }),
  })
}

// ─── Abandoned carts ──────────────────────────────────────────────────────────

// step 1: gentle nudge · step 2 (last): "still thinking it over?" + code if any
async function cartReminder({ cart, items, link, stopUrl, step, last, coupon }) {
  const st = await store()
  const first = (cart.name || '').split(' ')[0]
  const rows = items.map((i) => `<tr>
<td style="padding:10px 0;border-bottom:1px solid #F0EBE3;width:84px">${i.image ? `<img src="${esc(i.image)}" alt="" width="72" height="72" style="display:block;width:72px;height:72px;object-fit:cover;border:1px solid #F0EBE3">` : ''}</td>
<td style="padding:10px 12px;border-bottom:1px solid #F0EBE3;font-size:14px">${esc(i.name)}${i.variant ? `<br><span style="font-size:12px;color:#8B6355">${esc(i.variant)}</span>` : ''}${i.quantity > 1 ? `<br><span style="font-size:12px;color:#8B6355">Qty ${i.quantity}</span>` : ''}</td>
<td style="padding:10px 0;border-bottom:1px solid #F0EBE3;text-align:right;font-size:14px;white-space:nowrap">${money(i.price * i.quantity)}</td></tr>`).join('')
  const offer = coupon
    ? `<p style="background:#FAF7F4;border:1px dashed #C9A84C;padding:14px;text-align:center;font-size:14px">Use code <strong style="letter-spacing:.1em">${esc(coupon.code)}</strong>${coupon.type === 'percent' ? ` for ${coupon.value}% off` : coupon.type === 'fixed' ? ` for ${money(coupon.value)} off` : coupon.type === 'free_shipping' ? ' for free delivery' : ''} — it's applied when you open your bag.</p>`
    : ''
  sendLater({
    to: cart.email,
    subject: step === 1 ? 'You left something in your bag' : `Still thinking it over${first ? `, ${first}` : ''}?`,
    headers: { 'List-Unsubscribe': `<${stopUrl}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' },
    html: layout(st, {
      heading: step === 1 ? `Your bag is waiting${first ? `, ${esc(first)}` : ''}` : 'Your bag is still here',
      body: `<p>${step === 1
        ? 'You were almost done — we’ve saved your bag so you can pick up right where you left off.'
        : 'Handcrafted pieces don’t wait around forever. Your bag is saved for a little longer.'}</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:16px 0">${rows}</table>${offer}
<p style="font-size:13px;color:#8B6355">Free delivery on orders over ${money(st.freeOver)} · easy ${st.returnDays}-day returns · free leather customisation.</p>`,
      button: { label: 'Return to your bag', href: link },
      footerNote: `${last ? 'This is the last reminder we’ll send about this bag. ' : ''}<a href="${esc(stopUrl)}" style="color:#8B6355">Don’t send me bag reminders</a>.`,
    }),
  })
}

// ─── Newsletter ───────────────────────────────────────────────────────────────

function newsletter(st, { to, subject, bodyHtml, unsubscribeUrl }) {
  sendLater({
    to,
    subject,
    headers: { 'List-Unsubscribe': `<${unsubscribeUrl}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' },
    html: layout(st, {
      heading: subject,
      body: bodyHtml,
      button: { label: 'Shop FoldX', href: siteUrl('/') },
      footerNote: `You’re receiving this because you signed up for ${esc(st.name)} news. <a href="${esc(unsubscribeUrl)}" style="color:#8B6355">Unsubscribe</a>.`,
    }),
  })
}

module.exports = {
  orderPlaced, newOrderAlert, orderStatusChanged, refundIssued, returnUpdated,
  passwordReset, passwordChanged, newsletter, cartReminder, store, esc, layout,
}
