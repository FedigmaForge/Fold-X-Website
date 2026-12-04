const { Router } = require('express')
const prisma = require('../lib/prisma')
const { asyncRoute } = require('../middleware/errorHandler')
const { visibleProductWhere } = require('../lib/visibility')
const { siteUrl } = require('../lib/mailer')

const router = Router()

const xmlEsc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[c]))
const day = (d) => new Date(d).toISOString().slice(0, 10)

// GET /api/sitemap.xml — every public page, for search engines. nginx serves it
// at /sitemap.xml (see nginx.conf); robots.txt points there.
router.get('/sitemap.xml', asyncRoute(async (req, res) => {
  const [products, categories, collections, pages] = await Promise.all([
    prisma.product.findMany({ where: visibleProductWhere(), select: { slug: true, createdAt: true } }),
    prisma.category.findMany({ where: { isActive: true }, select: { id: true } }),
    prisma.collection.findMany({ where: { isActive: true }, select: { id: true } }),
    prisma.page.findMany({ where: { isPublished: true }, select: { slug: true, updatedAt: true } }),
  ])
  const urls = [
    ['/', null, '1.0'],
    ['/products', null, '0.8'],
    ['/new/women', null, '0.8'],
    ['/new/men', null, '0.8'],
    ['/gifts', null, '0.8'],
    ['/collections', null, '0.7'],
    ['/customisation', null, '0.6'],
    ['/journal', null, '0.5'],
    ['/contact', null, '0.4'],
    ...categories.map((c) => [`/products?category=${encodeURIComponent(c.id)}`, null, '0.7']),
    ...collections.map((c) => [`/collections/${encodeURIComponent(c.id)}`, null, '0.7']),
    ...products.map((p) => [`/products/${encodeURIComponent(p.slug)}`, p.createdAt, '0.9']),
    ...pages.map((p) => [`/pages/${encodeURIComponent(p.slug)}`, p.updatedAt, '0.3']),
  ]
  const body = urls.map(([path, lastmod, priority]) =>
    `  <url><loc>${xmlEsc(siteUrl(path))}</loc>${lastmod ? `<lastmod>${day(lastmod)}</lastmod>` : ''}<priority>${priority}</priority></url>`).join('\n')
  res.type('application/xml').set('Cache-Control', 'public, max-age=3600')
    .send(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${body}\n</urlset>\n`)
}))

module.exports = router
