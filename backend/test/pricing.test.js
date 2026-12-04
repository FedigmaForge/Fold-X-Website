// Checkout pricing, discounts and cash-on-delivery rules, against an in-memory
// stand-in for the database (no MySQL needed). Run: npm test
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { quoteOrder } = require('../src/lib/pricing')

const SETTINGS = {
  freeShippingThreshold: 999, flatShippingFee: 99, giftWrapFee: 149,
  codEnabled: true, codFee: 49, codMaxOrder: 15000, codMaxRefusals: 2, codMaxOpen: 2,
  customisationEnabled: true, customLeathers: 'Full Grain Leather, Pebbled Leather',
}

const product = (id, price, extra = {}) => ({
  id, name: `Bag ${id}`, slug: `bag-${id}`, price, originalPrice: null, images: [], category: 'Women', categoryId: 'women',
  hsnCode: null, gstRate: null, sku: null, costPrice: null, isActive: true, publishAt: null, allowCustomisation: true,
  material: 'Full Grain Leather', variants: [], ...extra,
})

const coupon = (code, extra = {}) => ({
  id: `c-${code}`, code, description: '', isActive: true, isAutomatic: false, type: 'percent', value: 10, maxDiscount: null,
  minSubtotal: 0, startsAt: null, endsAt: null, usageLimit: null, usedCount: 0, perCustomerLimit: null,
  firstOrderOnly: false, appliesTo: 'all', targetIds: [], ...extra,
})

function fakeDb({ products = [], coupons = [], settings = SETTINGS, orders = [], profiles = {} } = {}) {
  const byId = Object.fromEntries(products.map((p) => [p.id, p]))
  return {
    settings: { findUnique: async () => settings },
    product: { findUnique: async ({ where }) => byId[where.id] ?? null },
    coupon: {
      findUnique: async ({ where }) => coupons.find((c) => c.code === where.code) ?? null,
      findMany: async () => coupons.filter((c) => c.isAutomatic && c.isActive),
    },
    couponRedemption: { count: async () => 0 },
    order: { findMany: async () => orders },
    customerProfile: { findUnique: async ({ where }) => profiles[where.email] ?? null },
  }
}

const item = (id, quantity = 1, extra = {}) => ({ product: { id }, quantity, ...extra })

test('delivery is charged below the free-shipping threshold and free from it', async () => {
  const db = fakeDb({ products: [product('a', 500), product('b', 999)] })
  const small = await quoteOrder(db, { items: [item('a')] })
  assert.equal(small.shipping, 99)
  assert.equal(small.total, 599)
  const big = await quoteOrder(db, { items: [item('b')] })
  assert.equal(big.shipping, 0)
  assert.equal(big.total, 999)
})

test('prices come from the database, never from the browser', async () => {
  const db = fakeDb({ products: [product('a', 2500)] })
  const q = await quoteOrder(db, { items: [{ product: { id: 'a', price: 1 }, quantity: 2, price: 1 }] })
  assert.equal(q.subtotal, 5000)
})

test('gift wrap adds its fee', async () => {
  const db = fakeDb({ products: [product('a', 2000)] })
  const q = await quoteOrder(db, { items: [item('a')], giftWrap: true })
  assert.equal(q.giftWrapFee, 149)
  assert.equal(q.total, 2149)
})

test('bad quantities and hidden products are refused', async () => {
  const db = fakeDb({ products: [product('a', 100), product('hidden', 100, { isActive: false })] })
  await assert.rejects(quoteOrder(db, { items: [item('a', 0)] }), /Quantity/)
  await assert.rejects(quoteOrder(db, { items: [item('a', 1.5)] }), /Quantity/)
  await assert.rejects(quoteOrder(db, { items: [item('hidden')] }), /no longer available/)
  await assert.rejects(quoteOrder(db, { items: [] }), /empty/)
})

test('a percentage code respects its cap and is split across the lines', async () => {
  const db = fakeDb({
    products: [product('a', 3000), product('b', 1000)],
    coupons: [coupon('SAVE20', { value: 20, maxDiscount: 500 })],
  })
  const q = await quoteOrder(db, { items: [item('a'), item('b')], couponCode: 'save20' })
  assert.equal(q.discount, 500) // 20% of 4000 = 800, capped at 500
  assert.equal(q.discountCode, 'SAVE20')
  const split = q.lines.reduce((s, l) => s + l.snapshot.lineDiscount, 0)
  assert.equal(Math.round(split * 100) / 100, 500)
  assert.equal(q.total, 3500)
})

test('a code below its minimum or past its end date explains why', async () => {
  const db = fakeDb({
    products: [product('a', 1500)],
    coupons: [coupon('BIG', { minSubtotal: 5000 }), coupon('OLD', { endsAt: new Date('2020-01-01') })],
  })
  const min = await quoteOrder(db, { items: [item('a')], couponCode: 'BIG' })
  assert.equal(min.discount, 0)
  assert.match(min.couponError, /more to use this code/)
  const old = await quoteOrder(db, { items: [item('a')], couponCode: 'OLD' })
  assert.match(old.couponError, /expired/)
})

test('a better automatic discount beats a typed code, and says so', async () => {
  const db = fakeDb({
    products: [product('a', 4000)],
    coupons: [coupon('TEN', { value: 10 }), coupon('AUTO15', { value: 15, isAutomatic: true, description: 'Festive 15% off' })],
  })
  const q = await quoteOrder(db, { items: [item('a')], couponCode: 'TEN' })
  assert.equal(q.discount, 600)
  assert.equal(q.discountIsAutomatic, true)
  assert.match(q.couponNotice, /saves less/)
})

test('a free-delivery code removes the delivery charge', async () => {
  const db = fakeDb({ products: [product('a', 500)], coupons: [coupon('SHIPFREE', { type: 'free_shipping', value: 0 })] })
  const q = await quoteOrder(db, { items: [item('a')], couponCode: 'SHIPFREE' })
  assert.equal(q.shipping, 0)
  assert.equal(q.total, 500)
})

test('cash on delivery adds its fee, and is withheld above the limit or after refusals', async () => {
  const db = fakeDb({ products: [product('a', 2000), product('lux', 20000)] })
  const cod = await quoteOrder(db, { items: [item('a')], paymentMethod: 'cod', email: 'a@example.com' })
  assert.equal(cod.paymentMethod, 'cod')
  assert.equal(cod.codFee, 49)
  assert.equal(cod.total, 2049)

  const big = await quoteOrder(db, { items: [item('lux')], paymentMethod: 'cod', email: 'a@example.com' })
  assert.equal(big.codAvailable, false)
  assert.equal(big.paymentMethod, 'online')
  assert.equal(big.codFee, 0)

  const refused = fakeDb({
    products: [product('a', 2000)],
    orders: [1, 2].map(() => ({ customerEmail: 'r@example.com', paymentMethod: 'cod', codRefused: true, status: 'cancelled' })),
  })
  const r = await quoteOrder(refused, { items: [item('a')], paymentMethod: 'cod', email: 'r@example.com' })
  assert.equal(r.codAvailable, false)
})

test('variants must exist; free leather change is recorded but costs nothing', async () => {
  const withVariants = product('v', 3000, { variants: [{ id: 'v1', color: 'Tan', size: '', sku: 'V-TAN', stock: 3, isActive: true }] })
  const db = fakeDb({ products: [withVariants] })
  await assert.rejects(quoteOrder(db, { items: [item('v', 1, { variantId: 'nope' })] }), /available option/)
  const q = await quoteOrder(db, { items: [item('v', 1, { variantId: 'v1', variant: { leather: 'pebbled leather' } })] })
  assert.equal(q.subtotal, 3000)
  assert.equal(q.lines[0].snapshot.customLeather, 'Pebbled Leather')
  assert.equal(q.lines[0].snapshot.sku, 'V-TAN')
  await assert.rejects(quoteOrder(db, { items: [item('v', 1, { variantId: 'v1', variant: { leather: 'Snakeskin' } })] }), /no longer one of our leathers/)
})
