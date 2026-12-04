// First-time setup of a LIVE store database — no demo products, orders or
// customers. Safe to run more than once: it only creates what's missing.
//
//   npm run setup -- --email you@yourdomain.com --name "Your Name"
//   (in Docker: docker compose exec backend npm run setup -- --email … --name …)
//
// Creates:
//   • the Super Admin account (only if there is none yet) with a random
//     password, printed once — sign in and change it, then turn on 2FA
//   • the store settings row (fill in the details in admin → Settings)
//   • the bag categories used by the menu (Women, Men, Travel, Gifts)
//   • the About / FAQ / policy pages as unpublished drafts (admin → Pages)
//
// Run `npx prisma migrate deploy` first (the Docker image does that on start).
const crypto = require('crypto')
const bcrypt = require('bcryptjs')
const prisma = require('../src/lib/prisma')

const CATEGORIES = [
  { id: 'women', name: 'Women', icon: '👜', image: 'https://images.unsplash.com/photo-1560891958-68bb1fe7fb78?w=800&q=85',
    sub: ['Handbags', 'Tote Bags', 'Sling Bags', 'Shoulder Bags', 'Clutches', 'Wallets'] },
  { id: 'men', name: 'Men', icon: '💼', image: 'https://images.unsplash.com/photo-1643033998438-38b4211fa2d5?w=800&q=85',
    sub: ['Laptop Bags', 'Briefcases', 'Sling Bags', 'Backpacks', 'Wallets', 'Card Holders'] },
  { id: 'travel', name: 'Travel', icon: '🧳', image: 'https://images.unsplash.com/photo-1525103504173-8dc1582c7430?w=800&q=85',
    sub: ['Luggage & Trolleys', 'Duffle Bags', 'Backpacks', 'Passport Holders'] },
  { id: 'gifts', name: 'Gifts', icon: '🎁', image: 'https://images.unsplash.com/photo-1627123424574-724758594e93?w=800&q=85',
    sub: ['Gift Sets'] },
]

function arg(name) {
  const i = process.argv.indexOf(`--${name}`)
  return i > -1 ? process.argv[i + 1] : undefined
}

async function main() {
  const email = String(arg('email') ?? '').trim().toLowerCase()
  const name = String(arg('name') ?? 'Store Owner').trim()

  // 1. Super Admin
  const admins = await prisma.user.count({ where: { role: 'superadmin', isActive: true } })
  if (admins) {
    console.log('✓ A Super Admin already exists — no account created')
  } else {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      console.error('Please give the owner\'s email:  npm run setup -- --email you@yourdomain.com --name "Your Name"')
      process.exit(1)
    }
    if (await prisma.user.findUnique({ where: { email } })) {
      console.error(`${email} already has an account. Use a different email, or make that account a Super Admin from the database.`)
      process.exit(1)
    }
    const password = crypto.randomBytes(12).toString('base64url')
    await prisma.user.create({ data: { name, email, passwordHash: await bcrypt.hash(password, 10), role: 'superadmin' } })
    console.log('✓ Super Admin created')
    console.log(`    email:    ${email}`)
    console.log(`    password: ${password}`)
    console.log('    → sign in at /admin/login, change this password (My account) and turn on two-step login.')
  }

  // 2. Store settings (details are filled in from admin → Settings)
  if (await prisma.settings.findUnique({ where: { id: 1 } })) {
    console.log('✓ Store settings already exist')
  } else {
    await prisma.settings.create({ data: { id: 1, storeName: 'FoldX', tagline: 'Handcrafted Leather Goods', currency: 'INR', supportEmail: email } })
    console.log('✓ Store settings created — fill in address, GST and payment details in admin → Settings')
  }

  // 3. Categories
  let made = 0
  for (const [i, c] of CATEGORIES.entries()) {
    if (await prisma.category.findUnique({ where: { id: c.id } })) continue
    await prisma.category.create({ data: { ...c, sortOrder: i } })
    made++
  }
  console.log(`✓ Categories: ${made ? `${made} created` : 'already there'}`)

  // 4. Content pages (unpublished drafts)
  const pages = require('./defaultPages')
  let drafts = 0
  for (const [i, page] of pages.entries()) {
    if (await prisma.page.findUnique({ where: { slug: page.slug } })) continue
    await prisma.page.create({ data: { ...page, isPublished: false, sortOrder: i } })
    drafts++
  }
  console.log(`✓ Pages: ${drafts ? `${drafts} drafts created — review and publish them in admin → Pages` : 'already there'}`)

  console.log('\nSetup complete. Next: add your products in admin → Products.')
}

main()
  .catch((e) => {
    console.error(e)
    process.exit(1)
  })
  .finally(() => prisma.$disconnect())
