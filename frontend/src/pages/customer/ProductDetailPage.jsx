import { useState, useEffect, useRef } from 'react'
import { useParams, Link } from 'react-router-dom'
import { ShoppingCart, Zap, Heart, CheckCircle, Truck, ZoomIn, X, ChevronLeft, ChevronRight, Scissors, Plus, Minus } from 'lucide-react'
import StarRating from '@/components/ui/StarRating'
import { DiscountBadge } from '@/components/ui/Badge'
import { formatCurrency } from '@/utils/formatCurrency'
import { getProductBySlug, getReviewsByProduct, submitReview, getProducts, checkDelivery } from '@/services/api'
import useCartStore from '@/store/cartStore'
import useAuthStore from '@/store/authStore'
import useWishlistStore from '@/store/wishlistStore'
import ProductCard from '@/components/customer/ProductCard'
import toast from 'react-hot-toast'
import useDocumentMeta from '@/utils/useDocumentMeta'
import useSettingsStore from '@/store/settingsStore'
import useSiteContentStore from '@/store/siteContentStore'
import MarkdownLite from '@/components/ui/MarkdownLite'
import { fillProductInfo } from '@/utils/productInfo'
import { playableVideos } from '@/utils/video'
import { trackEvent } from '@/utils/analytics'
import { VideoPlayer, VideoThumb } from '@/components/customer/VideoPlayer'

// Care guidance by material — genuine, general leather-care knowledge rather
// than fabricated per-product specifics (there's no real data source for the
// latter, and inventing precise numbers is the same mistake as the old
// fabricated reviewCount field).
const CARE_BY_MATERIAL = {
  'Full Grain Leather': [
    'Wipe with a soft, dry cloth after each use to remove dust and oils',
    'Condition every 3–6 months with a leather conditioner to prevent drying',
    'Keep away from direct sunlight and prolonged moisture',
    'Store stuffed with paper to hold its shape when not in use',
  ],
  'Pebbled Leather': [
    'Wipe clean with a soft, dry cloth — avoid harsh chemical cleaners',
    'Condition occasionally to maintain the grain texture',
    'Avoid prolonged exposure to direct sunlight',
    'Store in the dust bag provided when not in use',
  ],
  'Croco Embossed Leather': [
    'Wipe gently with a dry cloth — avoid rubbing the embossed texture',
    'Keep away from water; blot (never rub) if it gets wet',
    'Condition sparingly, testing on a small area first',
    'Store away from direct heat and sunlight',
  ],
  'Patent Leather': [
    'Wipe with a soft, slightly damp cloth to keep the glossy finish',
    'Avoid contact with alcohol-based products, which can dull the shine',
    'Store flat or upright, away from other items that could scratch it',
  ],
  'Waxed Leather': [
    'Buff gently with a soft cloth to refresh the natural wax sheen',
    'Water beads on the surface — wipe off promptly rather than letting it soak in',
    'Re-wax occasionally if the surface starts to look dry',
  ],
  'Vegetable Tanned Leather': [
    'Handle with clean, dry hands — this leather develops a natural patina over time',
    'Avoid excess water and direct sunlight, which can darken it unevenly',
    'Condition lightly every few months to keep it supple',
  ],
}

const DEFAULT_CARE = [
  'Wipe with a soft, dry cloth after use',
  'Keep away from direct sunlight and moisture',
  'Store in a cool, dry place when not in use',
]

const PINCODE_KEY = 'foldx-pincode'
const readPincode = () => { try { return localStorage.getItem(PINCODE_KEY) || '' } catch { return '' } }

const addDays = (n) => {
  const d = new Date()
  d.setDate(d.getDate() + n)
  return d.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' })
}

// "Check delivery" — courier coverage and delivery dates for a pincode (Shiprocket)
function DeliveryCheck() {
  const [pincode, setPincode] = useState(readPincode)
  const [result, setResult] = useState(null)
  const [checking, setChecking] = useState(false)

  const check = async (e) => {
    e?.preventDefault()
    if (!/^[1-9]\d{5}$/.test(pincode)) { setResult({ error: 'Please enter a valid 6-digit pincode' }); return }
    setChecking(true)
    try {
      const r = await checkDelivery(pincode, { cod: true })
      setResult(r)
      try { localStorage.setItem(PINCODE_KEY, pincode) } catch { /* private mode */ }
    } catch (err) {
      setResult({ error: err.message })
    } finally {
      setChecking(false)
    }
  }

  return (
    <div>
      <form onSubmit={check} className="flex border border-border bg-cream">
        <input
          value={pincode}
          onChange={(e) => { setPincode(e.target.value.replace(/\D/g, '').slice(0, 6)); setResult(null) }}
          inputMode="numeric"
          autoComplete="postal-code"
          placeholder="Enter pincode to check delivery"
          aria-label="Delivery pincode"
          className="flex-1 min-w-0 bg-transparent px-3 py-2.5 text-xs font-sans text-brown placeholder:text-brown-mid/70 outline-none"
        />
        <button type="submit" disabled={checking} className="px-4 text-[10px] tracking-luxury font-sans uppercase text-brown hover:text-brown-mid disabled:opacity-50">
          {checking ? 'Checking…' : 'Check'}
        </button>
      </form>
      {result && (
        <div className="mt-2 text-xs font-sans space-y-1" role="status">
          {result.error && <p className="text-red-500">{result.error}</p>}
          {result.available === false && <p className="text-brown-mid">We deliver across India — you'll see delivery charges at checkout.</p>}
          {result.available && !result.serviceable && <p className="text-red-500">Sorry, we can't deliver to {pincode} yet.</p>}
          {result.available && result.serviceable && (
            <>
              <p className="text-brown flex items-center gap-1.5">
                <Truck size={13} className="shrink-0" />
                {result.minDays && result.maxDays
                  ? <>Delivery by <span className="font-normal">{addDays(result.minDays)} – {addDays(result.maxDays)}</span></>
                  : 'Delivery available'}
              </p>
              <p className="text-brown-mid">{result.cod ? 'Cash on delivery available' : 'Prepaid orders only for this pincode'}</p>
            </>
          )}
        </div>
      )}
    </div>
  )
}

// One expandable row of the product information list (Product Details,
// Product Care, Manufacturer Details …)
function InfoPanel({ id, title, open, onToggle, children }) {
  return (
    <div className="border-b border-border">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        aria-controls={`info-${id}`}
        className="w-full flex items-center justify-between gap-4 py-4 text-left text-sm font-sans text-brown hover:text-brown-mid transition-colors"
      >
        {title}
        {open ? <Minus size={16} strokeWidth={1.5} className="shrink-0" /> : <Plus size={16} strokeWidth={1.5} className="shrink-0" />}
      </button>
      {open && (
        <div id={`info-${id}`} className="pb-5 text-sm">
          {children}
        </div>
      )}
    </div>
  )
}

export default function ProductDetailPage() {
  const { slug } = useParams()
  const [product, setProduct] = useState(null)
  const [reviews, setReviews] = useState([])
  // Related pieces and the loaded page are kept with the slug they belong to, so
  // switching products shows the skeleton straight away (no stale content)
  const [related, setRelated] = useState({ slug: null, items: [] })
  const [loadedSlug, setLoadedSlug] = useState(null)
  const loading = loadedSlug !== slug
  const [mainImg, setMainImg] = useState(0)
  const [lightboxOpen, setLightboxOpen] = useState(false)
  const [selectedVariant, setSelectedVariant] = useState({})
  const [qty, setQty] = useState(1)
  const [customLeather, setCustomLeather] = useState('') // '' = the bag's standard leather
  const [tab, setTab] = useState('description')
  const [openPanel, setOpenPanel] = useState(null)
  const [reviewForm, setReviewForm] = useState({ rating: 5, title: '', body: '' })
  const [submittingReview, setSubmittingReview] = useState(false)
  const [showStickyBar, setShowStickyBar] = useState(false)
  const ctaRef = useRef(null)

  const { addItem, openCart } = useCartStore()
  const { isLoggedIn, user } = useAuthStore()
  const inWishlist = useWishlistStore((s) => (product ? s.isInWishlist(product.id) : false))
  const storeName = useSettingsStore((s) => s.storeName)
  const settings = useSettingsStore()
  const { customisationEnabled, customLeathers, customisationNote } = settings
  const productInfo = useSiteContentStore((s) => s.productInfo)
  // Search-engine title/description, editable per product in the admin
  useDocumentMeta(
    product ? `${product.metaTitle || product.name} | ${storeName}` : null,
    product ? (product.metaDescription || product.description) : null,
    { image: product?.images?.[0], type: 'product' },
  )
  const toggleWishlist = useWishlistStore((s) => s.toggleItem)

  useEffect(() => {
    let stale = false
    getProductBySlug(slug).then((p) => {
      if (stale) return
      setProduct(p)
      setMainImg(0)
      if (p) {
        // Fetched alongside product load, not after — keeps the review count
        // shown next to the star rating in sync with the Reviews tab count
        // instead of a stale/fabricated reviewCount field flashing first.
        getReviewsByProduct(p.id).then((r) => {
          if (stale) return
          setReviews(r)
          setLoadedSlug(slug)
        }).catch(() => { if (!stale) { setReviews([]); setLoadedSlug(slug) } })
        // Default selection: the first variant that's in stock (else the first)
        const vs = p.variants ?? []
        const first = vs.find((v) => v.stock > 0) ?? vs[0]
        setSelectedVariant(first ? { color: first.color, size: first.size } : (p.colors?.length ? { color: p.colors[0] } : {}))
        setQty(1)
        setCustomLeather('')
        setOpenPanel(null)
        setTab('description')
        // "Complete the Look" — other pieces from the same category, not the product itself
        getProducts({ category: p.categoryId }).then((all) => {
          if (!stale) setRelated({ slug, items: (Array.isArray(all) ? all : []).filter((x) => x.id !== p.id).slice(0, 4) })
        }).catch(() => {})
      } else {
        setLoadedSlug(slug)
      }
    }).catch(() => { if (!stale) { setProduct(null); setLoadedSlug(slug) } })
    return () => { stale = true }
  }, [slug])

  // Sticky mobile "Add to Bag" bar — shown once the real CTA row has scrolled
  // past the top of the viewport, hidden again if it's still below (initial load).
  useEffect(() => {
    const el = ctaRef.current
    if (!el) return
    const observer = new IntersectionObserver(
      ([entry]) => setShowStickyBar(!entry.isIntersecting && entry.boundingClientRect.top < 0),
      { threshold: 0 }
    )
    observer.observe(el)
    return () => observer.disconnect()
  }, [product])

  useEffect(() => {
    if (!lightboxOpen) return
    document.body.style.overflow = 'hidden'
    const onKey = (e) => {
      if (e.key === 'Escape') setLightboxOpen(false)
      if (e.key === 'ArrowRight') setMainImg((i) => Math.min((product?.images?.length || 1) - 1, i + 1))
      if (e.key === 'ArrowLeft') setMainImg((i) => Math.max(0, i - 1))
    }
    window.addEventListener('keydown', onKey)
    return () => {
      document.body.style.overflow = ''
      window.removeEventListener('keydown', onKey)
    }
  }, [lightboxOpen, product])

  const handleToggleWishlist = () => {
    const added = toggleWishlist(product)
    toast.success(added ? 'Saved to wishlist' : 'Removed from wishlist')
  }

  // ── Variants ── each colour/size combination has its own stock
  const variants = product?.variants ?? []
  const hasVariants = variants.length > 0
  const colorOptions = hasVariants ? [...new Set(variants.map((v) => v.color).filter(Boolean))] : (product?.colors ?? [])
  const sizeOptions = [...new Set(variants.map((v) => v.size).filter(Boolean))]
  const chosen = hasVariants
    ? variants.find((v) => v.color === (selectedVariant.color ?? '') && v.size === (selectedVariant.size ?? ''))
    : null
  const available = hasVariants ? (chosen?.stock ?? 0) : (product?.stock ?? 0)
  const inStockWith = (match) => variants.some((v) => match(v) && v.stock > 0)

  const chooseColor = (color) => {
    // Keep the size if that combination exists, else jump to the best size for this colour
    const sameSize = variants.find((v) => v.color === color && v.size === (selectedVariant.size ?? ''))
    const fallback = variants.find((v) => v.color === color && v.stock > 0) ?? variants.find((v) => v.color === color)
    const next = sameSize ?? fallback
    setSelectedVariant(next ? { color: next.color, size: next.size } : { ...selectedVariant, color })
    setQty(1)
  }
  const chooseSize = (size) => {
    setSelectedVariant((v) => ({ ...v, size }))
    setQty(1)
  }

  // ── Free customisation: the same bag made in another leather, at no charge
  const leatherOptions = String(customLeathers ?? '')
    .split(',')
    .map((l) => l.trim())
    .filter((l) => l && l.toLowerCase() !== (product?.material ?? '').toLowerCase())
  const canCustomise = !!product && customisationEnabled && product.allowCustomisation !== false && leatherOptions.length > 0

  // Only the attributes that matter, e.g. { color: 'Tan' } — shown in the bag
  const baseVariant = hasVariants
    ? Object.fromEntries(Object.entries({ color: chosen?.color, size: chosen?.size }).filter(([, v]) => v))
    : selectedVariant
  const variantForCart = canCustomise && customLeather ? { ...baseVariant, leather: customLeather } : baseVariant

  const addToBag = () => {
    addItem(product, Math.min(qty, available), variantForCart, chosen?.id)
    trackEvent('add_to_cart', { currency: 'INR', value: product.price * Math.min(qty, available), items: [{ item_id: product.id, item_name: product.name, quantity: Math.min(qty, available) }] })
  }

  const handleAddToCart = () => {
    addToBag()
    openCart()
    toast.success('Added to cart!')
  }

  const handleBuyNow = () => {
    addToBag()
    window.location.href = '/checkout'
  }

  const handleReviewSubmit = async (e) => {
    e.preventDefault()
    if (!isLoggedIn) { toast.error('Please sign in to leave a review'); return }
    setSubmittingReview(true)
    try {
      await submitReview({ productId: product.id, userName: user?.name, ...reviewForm })
      toast.success('Review submitted! It will appear after moderation.')
      setReviewForm({ rating: 5, title: '', body: '' })
    } catch (err) {
      toast.error(err.message || 'Failed to submit review')
    } finally {
      setSubmittingReview(false)
    }
  }

  if (loading) return (
    <div className="max-w-screen-xl mx-auto px-6 py-10 grid grid-cols-1 md:grid-cols-2 gap-10">
      <div className="aspect-square bg-cream-dark animate-pulse" />
      <div className="space-y-4">
        {[1,2,3,4,5].map(i => <div key={i} className={`bg-cream-dark animate-pulse ${i===1?'h-8':'h-4'}`} />)}
      </div>
    </div>
  )

  if (!product) return (
    <div className="text-center py-24">
      <p className="text-brown-mid font-sans font-light">Product not found</p>
      <Link to="/products" className="text-brown border-b border-brown pb-0.5 text-[11px] tracking-luxury font-sans uppercase mt-4 inline-block hover:text-brown-mid hover:border-brown-mid transition-colors">Browse All Products</Link>
    </div>
  )

  const imgs = product.images || []
  const videos = playableVideos(product)

  // ── Product information panels
  const countryOfOrigin = productInfo?.countryOfOrigin?.trim() || ''
  const sku = chosen?.sku || product.sku
  const detailRows = [
    ['Category', [product.category, product.subcategory].filter(Boolean).join(' · ')],
    ['Material', product.material],
    ['Colour', colorOptions.join(', ')],
    ['Size', sizeOptions.join(', ')],
    ['SKU', sku],
    ['Net quantity', '1 N (one piece)'],
    ['Country of origin', countryOfOrigin],
  ].filter(([, v]) => v)
  const markdownPanel = (text) => {
    const filled = fillProductInfo(text, settings, countryOfOrigin).trim()
    return filled ? <MarkdownLite source={filled} className="space-y-3 text-sm" /> : null
  }
  const infoPanels = [
    {
      id: 'details',
      title: 'Product Details',
      body: (
        <div className="space-y-4">
          {product.features?.length > 0 && (
            <ul className="space-y-2">
              {product.features.map((f) => (
                <li key={f} className="flex items-start gap-2 font-sans font-light text-brown-mid">
                  <CheckCircle size={15} className="text-brown shrink-0 mt-0.5" />
                  {f}
                </li>
              ))}
            </ul>
          )}
          <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 font-sans">
            {detailRows.map(([k, v]) => (
              <div key={k} className="contents">
                <dt className="text-brown-mid font-light">{k}</dt>
                <dd className="text-brown">{v}</dd>
              </div>
            ))}
          </dl>
        </div>
      ),
    },
    {
      id: 'care',
      title: 'Product Care',
      body: (
        <div className="space-y-3">
          {product.material && (
            <p className="text-xs font-sans text-brown-mid">Care guide for <span className="text-brown">{product.material}</span></p>
          )}
          <ul className="space-y-2">
            {(CARE_BY_MATERIAL[product.material] || DEFAULT_CARE).map((c) => (
              <li key={c} className="flex items-start gap-2 font-sans font-light text-brown-mid">
                <CheckCircle size={15} className="text-brown shrink-0 mt-0.5" />
                {c}
              </li>
            ))}
          </ul>
        </div>
      ),
    },
    { id: 'manufacturer', title: 'Manufacturer Details', body: markdownPanel(productInfo?.manufacturer) },
    { id: 'consumer-care', title: 'Consumer Care Details', body: markdownPanel(productInfo?.consumerCare) },
    { id: 'shipping', title: 'Delivery & Shipping Policy', body: markdownPanel(productInfo?.shipping) },
    { id: 'returns', title: 'Exchange & Returns Policy', body: markdownPanel(productInfo?.returns) },
  ].filter((p) => p.body)

  return (
    <>
    <div className="max-w-screen-xl mx-auto px-6 py-8 space-y-14">
      {/* Breadcrumb */}
      <nav className="text-[10px] tracking-luxury font-sans uppercase text-brown-mid">
        <Link to="/" className="hover:text-brown transition-colors">Home</Link>
        {' / '}
        <Link to={`/products?category=${product.categoryId}`} className="hover:text-brown transition-colors">{product.category}</Link>
        {' / '}
        <span className="text-brown">{product.name}</span>
      </nav>

      {/* Main content */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-10 lg:gap-16">
        {/* Gallery — thumbnail rail (left on desktop, below on mobile): photos, then
            videos with a play badge (as on Amazon). Main area: zoomable photo or the player. */}
        {(() => {
          const imgs = product.images || []
          const currentSrc = imgs[mainImg] || null
          const currentVideo = mainImg >= imgs.length ? videos[mainImg - imgs.length] : null
          const thumbCls = (on) => `relative w-16 h-16 sm:w-full sm:h-20 overflow-hidden border transition-colors shrink-0 ${on ? 'border-brown' : 'border-border hover:border-brown-mid'}`
          return (
            <div className="flex flex-col-reverse sm:flex-row gap-3">
              {imgs.length + videos.length > 1 && (
                <div className="flex sm:flex-col gap-2 sm:w-20 shrink-0 overflow-x-auto sm:overflow-visible no-scrollbar">
                  {imgs.map((img, i) => (
                    <button key={`i${i}`} onClick={() => setMainImg(i)} className={thumbCls(i === mainImg)} aria-label={`Photo ${i + 1}`}>
                      <img src={img} alt="" className="w-full h-full object-cover" />
                    </button>
                  ))}
                  {videos.map((v, i) => (
                    <button key={`v${i}`} onClick={() => setMainImg(imgs.length + i)} className={thumbCls(imgs.length + i === mainImg)} aria-label={`Play video${v.title ? `: ${v.title}` : ` ${i + 1}`}`}>
                      <VideoThumb video={v} fallback={imgs[0]} size="sm" />
                    </button>
                  ))}
                </div>
              )}
              {currentVideo ? (
                <div className="relative flex-1 aspect-square overflow-hidden bg-black border border-border">
                  <VideoPlayer video={currentVideo} autoPlay title={`${product.name} video`} />
                </div>
              ) : (
              <button
                type="button"
                onClick={() => currentSrc && setLightboxOpen(true)}
                className="group relative flex-1 aspect-square overflow-hidden bg-cream-dark border border-border cursor-zoom-in"
                aria-label="View larger image"
              >
                {currentSrc ? (
                  <img src={currentSrc} alt={product.name} className="w-full h-full object-cover" />
                ) : (
                  <div className="w-full h-full flex items-center justify-center">
                    <span className="text-[11px] tracking-luxury font-sans uppercase text-brown-mid">No Image</span>
                  </div>
                )}
                {currentSrc && (
                  <span className="absolute bottom-3 right-3 w-9 h-9 bg-cream/90 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
                    <ZoomIn size={16} className="text-brown" />
                  </span>
                )}
              </button>
              )}
            </div>
          )
        })()}

        {/* Product info */}
        <div className="space-y-6">
          <div>
            <p className="text-[10px] tracking-luxury font-sans uppercase text-brown-mid mb-2">{product.category}</p>
            <h1 className="font-serif text-3xl sm:text-4xl text-brown font-light leading-snug">{product.name}</h1>
          </div>

          <div className="flex items-center gap-3">
            <StarRating rating={product.rating} size={16} showValue />
            <span className="text-xs font-sans text-brown-mid">({reviews.length} review{reviews.length === 1 ? '' : 's'})</span>
            {available > 0 ? (
              <span className="text-xs font-sans text-brown-mid flex items-center gap-1">
                <CheckCircle size={13} /> {available <= 5 ? `Only ${available} left` : 'In Stock'}
              </span>
            ) : (
              <span className="text-xs font-sans text-red-500">{hasVariants && product.stock > 0 ? 'This option is sold out' : 'Out of Stock'}</span>
            )}
          </div>

          <div className="flex items-end gap-3">
            <span className="font-sans text-2xl text-brown font-light">{formatCurrency(product.price)}</span>
            {product.originalPrice > product.price && (
              <>
                <span className="text-base font-sans text-brown-mid line-through">{formatCurrency(product.originalPrice)}</span>
                <DiscountBadge discount={product.discount} />
              </>
            )}
          </div>
          {product.originalPrice > product.price && (
            <p className="text-xs font-sans text-brown-mid -mt-4">
              You save {formatCurrency(product.originalPrice - product.price)}
            </p>
          )}

          {/* Variants */}
          {colorOptions.length > 0 && (
            <div>
              <p className="label-brand">
                Color — <span className="normal-case text-brown">{selectedVariant.color}</span>
              </p>
              <div className="flex flex-wrap gap-2">
                {colorOptions.map((c) => {
                  const soldOut = hasVariants && !inStockWith((v) => v.color === c)
                  return (
                    <button
                      key={c}
                      onClick={() => chooseColor(c)}
                      title={soldOut ? 'Sold out' : undefined}
                      className={`px-3 py-1.5 border text-xs font-sans transition-colors ${selectedVariant.color === c ? 'border-brown bg-brown text-cream' : 'border-border text-brown hover:border-brown-mid'} ${soldOut ? 'line-through opacity-50' : ''}`}
                    >
                      {c}
                    </button>
                  )
                })}
              </div>
            </div>
          )}

          {sizeOptions.length > 0 && (
            <div>
              <p className="label-brand">
                Size — <span className="normal-case text-brown">{selectedVariant.size}</span>
              </p>
              <div className="flex flex-wrap gap-2">
                {sizeOptions.map((sz) => {
                  const exists = variants.some((v) => v.size === sz && v.color === (selectedVariant.color ?? ''))
                  const soldOut = !inStockWith((v) => v.size === sz && v.color === (selectedVariant.color ?? ''))
                  return (
                    <button
                      key={sz}
                      onClick={() => chooseSize(sz)}
                      disabled={!exists}
                      title={!exists ? 'Not available in this colour' : soldOut ? 'Sold out' : undefined}
                      className={`min-w-10 h-10 px-2 border text-xs font-sans transition-colors disabled:opacity-30 disabled:cursor-not-allowed ${selectedVariant.size === sz ? 'border-brown bg-brown text-cream' : 'border-border text-brown hover:border-brown-mid'} ${soldOut && exists ? 'line-through opacity-50' : ''}`}
                    >
                      {sz}
                    </button>
                  )
                })}
              </div>
            </div>
          )}

          {/* Free customisation — change the leather */}
          {canCustomise && (
            <div className="border border-border bg-cream-dark/40 p-4">
              <div className="flex items-center justify-between gap-3">
                <p className="flex items-center gap-2 text-[11px] tracking-luxury font-sans uppercase text-brown">
                  <Scissors size={14} strokeWidth={1.5} /> Customisation
                </p>
                <span className="text-[10px] tracking-luxury font-sans uppercase bg-brown text-cream px-2 py-0.5">Free</span>
              </div>
              <p className="mt-2 text-[12px] font-sans font-light text-brown-mid">
                Love the design in a different leather? Choose it here — no extra charge.
              </p>
              <div className="mt-3 flex flex-wrap gap-2" role="radiogroup" aria-label="Leather">
                <button
                  role="radio"
                  aria-checked={!customLeather}
                  onClick={() => setCustomLeather('')}
                  className={`px-3 py-1.5 border text-xs font-sans transition-colors ${!customLeather ? 'border-brown bg-brown text-cream' : 'border-border bg-cream text-brown hover:border-brown-mid'}`}
                >
                  Standard{product.material ? ` · ${product.material}` : ''}
                </button>
                {leatherOptions.map((l) => (
                  <button
                    key={l}
                    role="radio"
                    aria-checked={customLeather === l}
                    onClick={() => setCustomLeather(l)}
                    className={`px-3 py-1.5 border text-xs font-sans transition-colors ${customLeather === l ? 'border-brown bg-brown text-cream' : 'border-border bg-cream text-brown hover:border-brown-mid'}`}
                  >
                    {l}
                  </button>
                ))}
              </div>
              {customLeather && customisationNote && (
                <p className="mt-3 text-[11px] font-sans text-brown">{customisationNote}</p>
              )}
            </div>
          )}

          {/* Quantity */}
          <div className="flex items-center gap-3">
            <p className="text-[10px] tracking-luxury font-sans uppercase text-brown-mid">Quantity</p>
            <div className="flex items-center border border-border">
              <button onClick={() => setQty((q) => Math.max(1, q - 1))} className="px-3 py-2 hover:bg-cream-dark text-brown transition-colors">−</button>
              <span className="px-4 py-2 text-sm font-sans border-x border-border text-brown">{qty}</span>
              <button onClick={() => setQty((q) => Math.min(available, q + 1))} className="px-3 py-2 hover:bg-cream-dark text-brown transition-colors">+</button>
            </div>
            <span className="text-[11px] font-sans text-brown-mid">{available} available</span>
          </div>

          {/* CTA buttons */}
          <div ref={ctaRef} className="flex gap-3">
            <button
              onClick={handleAddToCart}
              disabled={available === 0}
              className="flex-1 flex items-center justify-center gap-2 btn-brand-secondary"
            >
              <ShoppingCart size={16} /> Add to Cart
            </button>
            <button
              onClick={handleBuyNow}
              disabled={available === 0}
              className="flex-1 flex items-center justify-center gap-2 btn-brand-primary"
            >
              <Zap size={16} /> Buy Now
            </button>
            <button
              onClick={handleToggleWishlist}
              className="p-3 border border-border hover:border-brown transition-colors"
              aria-label={inWishlist ? 'Remove from wishlist' : 'Add to wishlist'}
            >
              <Heart size={16} className="text-brown transition-colors" fill={inWishlist ? '#2C1810' : 'none'} />
            </button>
          </div>

          {/* Delivery info */}
          {settings.shiprocketEnabled && <DeliveryCheck />}
          <div className="bg-cream-dark p-4 space-y-2 border border-border">
            <div className="flex items-center gap-2 text-xs font-sans text-brown-mid">
              <Truck size={15} className="text-brown" />
              <span>Free delivery on orders of {formatCurrency(settings.freeShippingThreshold ?? 999)} or more</span>
            </div>
            <div className="flex items-center gap-2 text-xs font-sans text-brown-mid">
              <CheckCircle size={15} className="text-brown" />
              <span>{settings.returnWindowDays ?? 10}-day easy returns</span>
            </div>
          </div>

          {/* Product information — expandable panels */}
          <div className="border-t border-border">
            {infoPanels.map((p) => (
              <InfoPanel
                key={p.id}
                id={p.id}
                title={p.title}
                open={openPanel === p.id}
                onToggle={() => setOpenPanel((cur) => (cur === p.id ? null : p.id))}
              >
                {p.body}
              </InfoPanel>
            ))}
          </div>
        </div>
      </div>

      {/* Tabs */}
      <div>
        <div className="flex border-b border-border overflow-x-auto no-scrollbar">
          {['description', ...(videos.length ? ['videos'] : []), 'reviews'].map((t) => (
            <button
              key={t}
              onClick={() => setTab(t)}
              className={`shrink-0 px-3 sm:px-6 py-3 text-[11px] tracking-luxury font-sans uppercase transition-colors border-b-2 -mb-px ${tab === t ? 'border-brown text-brown' : 'border-transparent text-brown-mid hover:text-brown'}`}
            >
              {t}{t === 'reviews' && ` (${reviews.length})`}{t === 'videos' && ` (${videos.length})`}
            </button>
          ))}
        </div>

        <div className="py-8">
          {tab === 'description' && (
            <p className="font-sans font-light text-brown-mid leading-relaxed max-w-2xl">{product.description}</p>
          )}
          {tab === 'videos' && videos.length > 0 && (
            <div className="grid sm:grid-cols-2 gap-6 max-w-5xl">
              {videos.map((v, i) => (
                <figure key={`${v.url}-${i}`}>
                  <div className="relative aspect-video overflow-hidden bg-black">
                    <VideoPlayer video={v} title={v.title || `${product.name} — video ${i + 1}`} />
                  </div>
                  {v.title && <figcaption className="mt-2 text-sm font-sans text-brown">{v.title}</figcaption>}
                </figure>
              ))}
            </div>
          )}
          {tab === 'reviews' && (
            <div className="space-y-8 max-w-2xl">
              {reviews.length === 0 ? (
                <p className="text-brown-mid font-sans font-light text-sm">No reviews yet. Be the first!</p>
              ) : (
                reviews.map((r) => (
                  <div key={r.id} className="border border-border p-4">
                    <div className="flex items-center justify-between mb-2">
                      <div>
                        <p className="text-sm font-sans text-brown">{r.userName}</p>
                        <StarRating rating={r.rating} size={13} />
                      </div>
                      <p className="text-xs font-sans text-brown-mid">{r.date}</p>
                    </div>
                    <p className="text-sm font-sans text-brown mb-1">{r.title}</p>
                    <p className="text-sm font-sans font-light text-brown-mid">{r.body}</p>
                  </div>
                ))
              )}

              {/* Review form */}
              <div className="border border-border p-5">
                <h4 className="font-serif text-lg text-brown mb-4">Write a Review</h4>
                <form onSubmit={handleReviewSubmit} className="space-y-3">
                  <div>
                    <p className="label-brand">Your Rating</p>
                    <StarRating
                      rating={reviewForm.rating}
                      size={22}
                      interactive
                      onChange={(r) => setReviewForm((f) => ({ ...f, rating: r }))}
                    />
                  </div>
                  <input
                    required
                    value={reviewForm.title}
                    onChange={(e) => setReviewForm((f) => ({ ...f, title: e.target.value }))}
                    placeholder="Review title"
                    className="input-brand"
                  />
                  <textarea
                    required
                    rows={3}
                    value={reviewForm.body}
                    onChange={(e) => setReviewForm((f) => ({ ...f, body: e.target.value }))}
                    placeholder="Share your experience with this product…"
                    className="input-brand resize-none"
                  />
                  <button
                    type="submit"
                    disabled={submittingReview}
                    className="btn-brand-primary"
                  >
                    {submittingReview ? 'Submitting…' : 'Submit Review'}
                  </button>
                </form>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Complete the Look */}
      {related.slug === slug && related.items.length > 0 && (
        <div>
          <div className="text-center mb-8">
            <p className="text-[10px] tracking-luxury font-sans uppercase text-brown-mid mb-2">You May Also Like</p>
            <h2 className="font-serif text-3xl text-brown font-light">Complete the Look</h2>
          </div>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 lg:gap-6">
            {related.items.map((p) => <ProductCard key={p.id} product={p} />)}
          </div>
        </div>
      )}
    </div>

    {/* Lightbox */}
    {lightboxOpen && (
      <div className="fixed inset-0 z-[60] bg-brown/95 flex items-center justify-center" onClick={() => setLightboxOpen(false)}>
        <button
          onClick={() => setLightboxOpen(false)}
          className="absolute top-5 right-5 text-cream hover:text-gold transition-colors"
          aria-label="Close"
        >
          <X size={28} strokeWidth={1.5} />
        </button>
        {imgs.length > 1 && (
          <button
            onClick={(e) => { e.stopPropagation(); setMainImg((i) => Math.max(0, i - 1)) }}
            disabled={mainImg === 0}
            className="absolute left-4 sm:left-8 text-cream hover:text-gold transition-colors disabled:opacity-30"
            aria-label="Previous image"
          >
            <ChevronLeft size={32} strokeWidth={1.5} />
          </button>
        )}
        <img
          src={imgs[mainImg]}
          alt={product.name}
          onClick={(e) => e.stopPropagation()}
          className="max-w-[85vw] max-h-[85vh] object-contain"
        />
        {imgs.length > 1 && (
          <button
            onClick={(e) => { e.stopPropagation(); setMainImg((i) => Math.min(imgs.length - 1, i + 1)) }}
            disabled={mainImg === imgs.length - 1}
            className="absolute right-4 sm:right-8 text-cream hover:text-gold transition-colors disabled:opacity-30"
            aria-label="Next image"
          >
            <ChevronRight size={32} strokeWidth={1.5} />
          </button>
        )}
        {imgs.length > 1 && (
          <span className="absolute bottom-6 text-[11px] tracking-luxury font-sans text-cream/70">
            {mainImg + 1} / {imgs.length}
          </span>
        )}
      </div>
    )}

    {/* Sticky mobile add-to-bag bar */}
    {showStickyBar && (
      <div className="sm:hidden fixed bottom-0 left-0 right-0 z-40 bg-cream border-t border-border px-4 py-3 flex items-center gap-3 shadow-[0_-4px_12px_rgba(0,0,0,0.06)]">
        <div className="flex-1 min-w-0">
          <p className="text-xs font-sans text-brown truncate">{product.name}</p>
          <p className="text-sm font-sans text-brown">{formatCurrency(product.price)}</p>
        </div>
        <button
          onClick={handleAddToCart}
          disabled={available === 0}
          className="btn-brand-primary flex items-center gap-2 shrink-0"
        >
          <ShoppingCart size={15} /> Add to Cart
        </button>
      </div>
    )}
    </>
  )
}
