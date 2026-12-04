import { useState, useEffect } from 'react'
import { useSearchParams, useParams, Navigate } from 'react-router-dom'
import { SlidersHorizontal, X, ChevronDown } from 'lucide-react'
import ProductCard from '@/components/customer/ProductCard'
import { CategoryBanner, SubcategoryStrip, Breadcrumb } from '@/components/customer/CategoryBanner'
import { pickBanner, toSlug } from '@/utils/categoryBanner'
import useSiteContentStore from '@/store/siteContentStore'
import { getProducts, getCategories, getCollections } from '@/services/api'
import useDocumentMeta from '@/utils/useDocumentMeta'

const SORT_OPTIONS = [
  { value: 'featured',   label: 'Featured' },
  { value: 'rating',     label: 'Top rated' },
  { value: 'name-asc',   label: 'Alphabetically, A–Z' },
  { value: 'name-desc',  label: 'Alphabetically, Z–A' },
  { value: 'price-asc',  label: 'Price, low to high' },
  { value: 'price-desc', label: 'Price, high to low' },
  { value: 'newest',     label: 'Date, new to old' },
  { value: 'oldest',     label: 'Date, old to new' },
]
// The API sorts by price / rating / date; the rest are applied here
const SERVER_SORT = { featured: 'rating', 'name-asc': undefined, 'name-desc': undefined, oldest: 'newest' }
function clientSort(list, sort) {
  if (sort === 'featured') return [...list].sort((a, b) => Number(!!b.isFeatured) - Number(!!a.isFeatured))
  if (sort === 'name-asc') return [...list].sort((a, b) => a.name.localeCompare(b.name))
  if (sort === 'name-desc') return [...list].sort((a, b) => b.name.localeCompare(a.name))
  if (sort === 'oldest') return [...list].reverse()
  return list
}

// Material and colour filters list what the catalogue actually contains
const uniqueSorted = (values) => [...new Set(values.filter(Boolean))].sort((a, b) => a.localeCompare(b))


const BADGES = [
  { value: 'best-seller',     label: 'Best Sellers' },
  { value: 'new',             label: 'New Arrivals' },
  { value: 'online-exclusive',label: 'Online Exclusive' },
  { value: 'limited-edition', label: 'Limited Edition' },
]

// ── Special collection pages, laid out like any listing page ──────────────────
//   /gifts          the gift store: shelves by recipient (?for=) and budget (?under=)
//   /new/women|men  New in Women / New in Men: the latest bags for her / him

// Gift shelves. A recipient and a budget can be combined (e.g. for her, under ₹4,999).
const GIFT_SHELVES = [
  { slug: 'for-her',     label: 'For Her',       param: 'for',   value: 'her',   category: 'women' },
  { slug: 'for-him',     label: 'For Him',       param: 'for',   value: 'him',   category: 'men' },
  { slug: 'gift-sets',   label: 'Gift Sets',     param: 'for',   value: 'sets',  category: 'gifts' },
  { slug: 'under-4999',  label: 'Under ₹4,999',  param: 'under', value: '4999',  maxPrice: 4999 },
  { slug: 'under-9999',  label: 'Under ₹9,999',  param: 'under', value: '9999',  maxPrice: 9999 },
  { slug: 'under-19999', label: 'Under ₹19,999', param: 'under', value: '19999', maxPrice: 19999 },
]

const NEW_IN = {
  women: { title: 'New in Women', sub: 'The latest handbags, totes, slings and wallets from our workshop' },
  men:   { title: 'New in Men',   sub: 'The latest laptop bags, briefcases, slings and wallets from our workshop' },
}
const NEW_IN_DAYS = 90
const NEW_IN_MIN = 8 // fewer genuinely new pieces than this → also show the most recent 12

// Pieces marked NEW or added in the last 90 days, topped up with the most
// recent ones so the page is never near-empty. Keeps the list's own order.
function newArrivals(list) {
  const cutoff = Date.now() - NEW_IN_DAYS * 24 * 60 * 60 * 1000
  const fresh = new Set(list.filter((p) => p.badge === 'NEW' || new Date(p.createdAt).getTime() >= cutoff).map((p) => p.id))
  if (fresh.size < NEW_IN_MIN) {
    const latest = [...list].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)).slice(0, 12)
    latest.forEach((p) => fresh.add(p.id))
  }
  return list.filter((p) => fresh.has(p.id))
}

function FilterGroup({ title, children, defaultOpen = true }) {
  const [open, setOpen] = useState(defaultOpen)
  return (
    <div className="border-b border-border pb-5 mb-5">
      <button
        onClick={() => setOpen((o) => !o)}
        className="flex items-center justify-between w-full text-[10px] tracking-luxury font-sans uppercase text-brown mb-3"
      >
        {title}
        <ChevronDown size={13} strokeWidth={1.5} className={`transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && children}
    </div>
  )
}

export default function ProductListingPage({ preset }) {
  const [searchParams, setSearchParams] = useSearchParams()
  const { gender: routeGender } = useParams()
  const isGifts = preset === 'gifts'
  const newIn = preset === 'new' ? NEW_IN[routeGender] : null
  const giftHero = useSiteContentStore((s) => s.giftStore)
  // Results are kept with the query they answer, so "loading" is simply a
  // mismatch with the current query (and a slow, outdated reply is ignored)
  const [result, setResult] = useState({ key: null, products: [] })
  const [categories, setCategories] = useState([])
  const [collections, setCollections] = useState([])
  const [facets, setFacets] = useState({ materials: [], colors: [] })
  const [allProducts, setAllProducts] = useState([]) // whole catalogue: filter options + type thumbnails
  const banners = useSiteContentStore((s) => s.categoryBanners)
  const [filtersOpen, setFiltersOpen] = useState(false)

  useEffect(() => {
    getCategories().then(setCategories).catch(() => {})
    getCollections().then(setCollections).catch(() => {})
    getProducts().then((all) => {
      setAllProducts(all)
      setFacets({
        materials: uniqueSorted(all.map((p) => p.material)),
        colors: uniqueSorted(all.flatMap((p) => p.colors ?? [])),
      })
    }).catch(() => {})
  }, [])

  const category   = searchParams.get('category')  || ''
  const gender     = searchParams.get('gender')     || ''
  const type       = searchParams.get('type')       || '' // subcategory slug from menu links
  const search     = searchParams.get('search')     || ''
  const sort       = SORT_OPTIONS.some((o) => o.value === searchParams.get('sort')) ? searchParams.get('sort') : (newIn ? 'newest' : 'featured')
  const badge      = searchParams.get('badge')      || ''
  const collection = searchParams.get('collection') || ''
  const sale       = searchParams.get('sale')       || '' // "Special Prices"
  const material   = searchParams.get('material')   || ''
  const color      = searchParams.get('color')      || ''
  const minPrice   = searchParams.get('minPrice')   ? Number(searchParams.get('minPrice'))  : undefined
  const maxPrice   = searchParams.get('maxPrice')   ? Number(searchParams.get('maxPrice'))  : undefined
  // Gift shelves (only on /gifts)
  const forShelf   = isGifts ? GIFT_SHELVES.find((g) => g.param === 'for' && g.value === searchParams.get('for')) : null
  const underShelf = isGifts ? GIFT_SHELVES.find((g) => g.param === 'under' && g.value === searchParams.get('under')) : null
  // What the page is scoped to, before the shopper's own filters
  const scopeCategory = newIn ? routeGender : isGifts ? forShelf?.category : (category || gender)
  const priceCaps = [maxPrice, underShelf?.maxPrice].filter((n) => n !== undefined)
  const effectiveMaxPrice = priceCaps.length ? Math.min(...priceCaps) : undefined

  const setParam = (key, value) => {
    const next = new URLSearchParams(searchParams)
    if (value) next.set(key, value)
    else next.delete(key)
    setSearchParams(next)
  }

  const clearAll = () => setSearchParams({})

  const activeFilterCount = [category, gender, type, badge, collection, sale, material, color, minPrice, maxPrice, forShelf, underShelf]
    .filter(Boolean).length

  const queryKey = JSON.stringify([scopeCategory, type, collection, sale, search, sort, badge, material, color, minPrice, effectiveMaxPrice, !!newIn])
  useEffect(() => {
    let stale = false
    const serverSort = sort in SERVER_SORT ? SERVER_SORT[sort] : sort
    getProducts({ category: scopeCategory, type, collection, sale, search, sort: serverSort, minPrice, maxPrice: effectiveMaxPrice }).then((data) => {
      let filtered = newIn ? newArrivals(data) : [...data]
      if (badge)    filtered = filtered.filter((p) => p.badge?.toLowerCase().replace(/\s/g, '-') === badge)
      if (material) filtered = filtered.filter((p) => p.material === material)
      if (color)    filtered = filtered.filter((p) => p.colors?.includes(color))
      if (!stale) setResult({ key: queryKey, products: clientSort(filtered, sort) })
    }).catch(() => { if (!stale) setResult({ key: queryKey, products: [] }) })
    return () => { stale = true }
  }, [queryKey]) // eslint-disable-line react-hooks/exhaustive-deps -- queryKey covers every input
  const loading = result.key !== queryKey
  const products = result.products

  const typeLabel = type.split('-').map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ')
  const baseTitle = search
    ? `Search: "${search}"`
    : sale
      ? 'Special Prices'
    : collection
      ? collections.find((c) => c.id === collection)?.name || 'Collection'
    : gender
      ? gender === 'women' ? "Women's Collection" : "Men's Collection"
      : category
        ? categories.find((c) => c.id === category)?.name || category
        : 'All Products'
  const pageTitle = newIn
    ? (type ? `${newIn.title} · ${typeLabel}` : newIn.title)
    : isGifts
      ? [forShelf?.label, underShelf?.label].filter(Boolean).join(' · ') || 'Gift Store'
      : type && !search ? `${baseTitle} · ${typeLabel}` : baseTitle
  useDocumentMeta(
    newIn ? `${newIn.title} · FoldX` : isGifts ? `Gift Store${forShelf || underShelf ? ` · ${pageTitle}` : ''} · FoldX` : `${pageTitle === 'All Products' ? 'All Bags' : pageTitle} · FoldX`,
    newIn ? newIn.sub : isGifts ? 'Handcrafted leather gifts for her and for him — gift wrap and a personal note available at checkout.' : `Shop ${pageTitle === 'All Products' ? 'all FoldX bags' : pageTitle} — handcrafted leather, free customisation and easy returns.`,
    { noindex: !!search },
  )

  // ── Banner, breadcrumb and bag-type thumbnails
  const catId = newIn ? routeGender : isGifts ? '' : (category || gender)
  const catObj = categories.find((c) => c.id === catId)
  const banner = newIn
    ? pickBanner(banners, new URLSearchParams({ gender: routeGender, ...(type && { type }) }))
    : pickBanner(banners, searchParams)
  const genericBanner = !banner || banner.link === '/products'
  // A page no banner is set up for (e.g. a collection filter) keeps its own title
  let bannerTitle = genericBanner && pageTitle !== 'All Products' ? pageTitle : banner?.title ?? pageTitle
  let bannerImage = banner?.image || catObj?.image || ''
  if (newIn) bannerTitle = newIn.title
  if (isGifts) { bannerTitle = forShelf || underShelf ? pageTitle : giftHero.title; bannerImage = giftHero.image }
  const catHref = newIn ? `/new/${routeGender}` : catId ? (gender ? `/products?gender=${gender}` : `/products?category=${catId}`) : null
  const typeName = catObj?.sub?.find((n) => toSlug(n).startsWith(type))
  const crumbs = newIn
    ? [
        { label: 'New In', href: '/products?badge=new' },
        { label: newIn.title, href: type ? catHref : null },
        ...(type ? [{ label: typeName ?? typeLabel }] : []),
      ]
    : isGifts
      ? [
          { label: 'Gifts', href: forShelf || underShelf ? '/gifts' : null },
          ...(forShelf || underShelf ? [{ label: pageTitle }] : []),
        ]
      : [
          ...(catObj ? [{ label: catObj.name, href: type ? catHref : null }] : []),
          ...(type ? [{ label: typeName ?? typeLabel }] : []),
          ...(!catObj && !type ? [{ label: bannerTitle }] : []),
        ]
  // Each bag type in this category that has at least one product, pictured by its first product
  const typeItems = (catObj?.sub ?? [])
    .map((name) => ({
      label: name,
      slug: toSlug(name),
      image: allProducts.find((p) => p.categoryId === catObj.id && p.subcategory && toSlug(p.subcategory) === toSlug(name))?.images?.[0],
    }))
    .filter((it) => it.image)

  const toggleShelf = (shelf) => setParam(shelf.param, searchParams.get(shelf.param) === shelf.value ? '' : shelf.value)

  if (preset === 'new' && !newIn) return <Navigate to="/products?badge=new" replace />

  const renderFilterPanel = () => (
    <div>
      {isGifts && [['for', 'Gift For'], ['under', 'Budget']].map(([param, title]) => (
        <FilterGroup key={param} title={title}>
          <div className="space-y-1">
            {GIFT_SHELVES.filter((g) => g.param === param).map((g) => {
              const on = searchParams.get(param) === g.value
              return (
                <button
                  key={g.slug}
                  onClick={() => toggleShelf(g)}
                  className={`flex items-center gap-2 w-full text-left text-[12px] font-sans py-1.5 transition-colors ${on ? 'text-brown font-medium' : 'text-brown-mid hover:text-brown'}`}
                >
                  <span className={`w-2.5 h-2.5 border border-brown-mid inline-block flex-shrink-0 ${on ? 'bg-brown border-brown' : ''}`} />
                  {g.label}
                </button>
              )
            })}
          </div>
        </FilterGroup>
      ))}
      {!preset && <FilterGroup title="Category">
        <div className="space-y-1">
          <button
            onClick={() => { setParam('category', ''); setParam('gender', '') }}
            className={`block w-full text-left text-[12px] font-sans py-1.5 transition-colors ${!category && !gender ? 'text-brown font-medium' : 'text-brown-mid hover:text-brown'}`}
          >
            All Products
          </button>
          <button
            onClick={() => { setParam('gender', 'women'); setParam('category', '') }}
            className={`block w-full text-left text-[12px] font-sans py-1.5 transition-colors ${gender === 'women' ? 'text-brown font-medium' : 'text-brown-mid hover:text-brown'}`}
          >
            Women
          </button>
          <button
            onClick={() => { setParam('gender', 'men'); setParam('category', '') }}
            className={`block w-full text-left text-[12px] font-sans py-1.5 transition-colors ${gender === 'men' ? 'text-brown font-medium' : 'text-brown-mid hover:text-brown'}`}
          >
            Men
          </button>
          {categories.filter((c) => !['women', 'men'].includes(c.id)).map((cat) => (
            <button
              key={cat.id}
              onClick={() => { setParam('category', cat.id); setParam('gender', '') }}
              className={`flex items-center justify-between w-full text-left text-[12px] font-sans py-1.5 transition-colors ${category === cat.id ? 'text-brown font-medium' : 'text-brown-mid hover:text-brown'}`}
            >
              {cat.name}
            </button>
          ))}
        </div>
      </FilterGroup>}

      <FilterGroup title="Material">
        <div className="space-y-1">
          {facets.materials.map((m) => (
            <button
              key={m}
              onClick={() => setParam('material', material === m ? '' : m)}
              className={`flex items-center gap-2 w-full text-left text-[12px] font-sans py-1.5 transition-colors ${material === m ? 'text-brown font-medium' : 'text-brown-mid hover:text-brown'}`}
            >
              <span className={`w-2.5 h-2.5 border border-brown-mid inline-block flex-shrink-0 ${material === m ? 'bg-brown border-brown' : ''}`} />
              {m}
            </button>
          ))}
        </div>
      </FilterGroup>

      <FilterGroup title="Color">
        <div className="flex flex-wrap gap-2">
          {facets.colors.map((c) => (
            <button
              key={c}
              onClick={() => setParam('color', color === c ? '' : c)}
              className={`text-[10px] tracking-wide font-sans px-2.5 py-1 border transition-colors ${color === c ? 'border-brown bg-brown text-cream' : 'border-border text-brown-mid hover:border-brown hover:text-brown'}`}
            >
              {c}
            </button>
          ))}
        </div>
      </FilterGroup>

      {collections.length > 0 && (
        <FilterGroup title="Collection">
          <div className="space-y-1">
            {collections.map((c) => (
              <button
                key={c.id}
                onClick={() => setParam('collection', collection === c.id ? '' : c.id)}
                className={`block w-full text-left text-[12px] font-sans py-1.5 transition-colors ${collection === c.id ? 'text-brown font-medium' : 'text-brown-mid hover:text-brown'}`}
              >
                {c.name}
              </button>
            ))}
          </div>
        </FilterGroup>
      )}

      <FilterGroup title="Highlights">
        <div className="space-y-1">
          <button
            onClick={() => setParam('sale', sale ? '' : '1')}
            className={`block w-full text-left text-[12px] font-sans py-1.5 transition-colors ${sale ? 'text-brown font-medium' : 'text-brown-mid hover:text-brown'}`}
          >
            Special Prices
          </button>
          {BADGES.map((b) => (
            <button
              key={b.value}
              onClick={() => setParam('badge', badge === b.value ? '' : b.value)}
              className={`block w-full text-left text-[12px] font-sans py-1.5 transition-colors ${badge === b.value ? 'text-brown font-medium' : 'text-brown-mid hover:text-brown'}`}
            >
              {b.label}
            </button>
          ))}
        </div>
      </FilterGroup>

      <FilterGroup title="Price Range" defaultOpen={false}>
        <div className="flex gap-3">
          <div className="flex-1">
            <input
              type="number"
              placeholder="Min ₹"
              defaultValue={minPrice}
              onBlur={(e) => setParam('minPrice', e.target.value)}
              className="w-full border-b border-border bg-transparent outline-none text-[12px] font-sans text-brown py-1 placeholder:text-brown-mid"
            />
          </div>
          <span className="text-brown-mid text-[12px] font-sans self-end pb-1">–</span>
          <div className="flex-1">
            <input
              type="number"
              placeholder="Max ₹"
              defaultValue={maxPrice}
              onBlur={(e) => setParam('maxPrice', e.target.value)}
              className="w-full border-b border-border bg-transparent outline-none text-[12px] font-sans text-brown py-1 placeholder:text-brown-mid"
            />
          </div>
        </div>
      </FilterGroup>

      {activeFilterCount > 0 && (
        <button
          onClick={clearAll}
          className="text-[10px] tracking-luxury font-sans uppercase text-brown-mid hover:text-brown transition-colors"
        >
          Clear All ({activeFilterCount})
        </button>
      )}
    </div>
  )

  const wrap = 'max-w-[1600px] mx-auto px-3 sm:px-6 lg:px-10'

  return (
    <div className="bg-cream min-h-screen">
      {/* Banner: category pages and the gift store (admin → Storefront). New In pages have none. */}
      {!search && !newIn && <CategoryBanner image={bannerImage} title={bannerTitle} tone={isGifts ? 'brown' : undefined} />}

      <div className={`${wrap} pt-6 space-y-6`}>
        <Breadcrumb trail={search ? [{ label: pageTitle }] : crumbs} />
        {(search || newIn) && <h1 className={search ? 'font-serif text-4xl text-brown font-light' : 'sr-only'}>{pageTitle}</h1>}
        {!search && !preset && (
          <SubcategoryStrip items={typeItems} active={type} onPick={(slug) => setParam('type', slug)} />
        )}
      </div>

      {/* Toolbar: filters drawer + count on the left, sort on the right */}
      <div className={`${wrap} pt-6 pb-6 flex items-center justify-between gap-3`}>
        <div className="flex items-center gap-3 sm:gap-4">
          <button
            onClick={() => setFiltersOpen(true)}
            className="flex items-center gap-1.5 border border-brown/40 hover:border-brown px-2.5 py-1.5 text-[10px] tracking-[0.12em] font-sans uppercase text-brown transition-colors"
          >
            <SlidersHorizontal size={12} strokeWidth={1.5} />
            Filter By{activeFilterCount > 0 ? ` (${activeFilterCount})` : ''}
          </button>
          {!loading && (
            <p className="text-[12px] font-sans text-brown">
              <span className="font-medium">{products.length}</span> Product{products.length === 1 ? '' : 's'}
            </p>
          )}
        </div>
        <label className="relative flex items-center border border-brown/40 hover:border-brown transition-colors">
          <span className="sr-only">Sort by</span>
          <select
            value={sort}
            onChange={(e) => setParam('sort', e.target.value)}
            className="appearance-none bg-transparent outline-none text-[10px] tracking-[0.12em] font-sans uppercase text-brown cursor-pointer pl-2.5 pr-7 py-1.5 max-w-[46vw]"
          >
            {SORT_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>{o.value === sort ? `Sort by: ${o.label}` : o.label}</option>
            ))}
          </select>
          <ChevronDown size={12} strokeWidth={1.5} className="absolute right-2 text-brown pointer-events-none" />
        </label>
      </div>

      {/* Products — 4 across on computers */}
      <div className={`${wrap} pb-16`}>
        {loading ? (
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-x-3 gap-y-8 lg:gap-x-6 lg:gap-y-12">
            {Array.from({ length: 8 }).map((_, i) => (
              <div key={i} className="bg-cream-dark animate-pulse aspect-square" />
            ))}
          </div>
        ) : products.length === 0 ? (
          <div className="text-center py-28">
            <p className="font-serif text-2xl text-brown font-light mb-3">No pieces found</p>
            <p className="text-[12px] font-sans text-brown-mid mb-6">Try adjusting your filters or explore all products</p>
            <button
              onClick={clearAll}
              className="text-[10px] tracking-luxury font-sans uppercase text-brown border-b border-brown pb-0.5 hover:text-brown-mid hover:border-brown-mid transition-colors"
            >
              Clear Filters
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-x-3 gap-y-8 lg:gap-x-6 lg:gap-y-12">
            {products.map((p) => <ProductCard key={p.id} product={p} />)}
          </div>
        )}
      </div>

      {/* Filter drawer (all screen sizes) */}
      {filtersOpen && (
        <>
          <div className="fixed inset-0 bg-brown/50 z-40" onClick={() => setFiltersOpen(false)} />
          <div className="fixed inset-y-0 left-0 w-[85vw] max-w-sm bg-cream z-50 flex flex-col" role="dialog" aria-label="Filters">
            <div className="flex items-center justify-between px-6 py-5 border-b border-border">
              <span className="text-[11px] tracking-luxury font-sans uppercase text-brown">Filter By</span>
              <button onClick={() => setFiltersOpen(false)} aria-label="Close filters">
                <X size={18} strokeWidth={1.5} className="text-brown" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto px-6 py-6">
              {renderFilterPanel()}
            </div>
            <div className="px-6 py-4 border-t border-border">
              <button
                onClick={() => setFiltersOpen(false)}
                className="w-full bg-brown text-cream text-[10px] tracking-luxury font-sans uppercase py-3 hover:bg-brown-light transition-colors"
              >
                Show {products.length} Result{products.length === 1 ? '' : 's'}
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  )
}
