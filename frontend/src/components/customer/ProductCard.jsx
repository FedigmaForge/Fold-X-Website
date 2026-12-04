import { Link } from 'react-router-dom'
import { Heart, Plus } from 'lucide-react'
import { formatCurrency } from '@/utils/formatCurrency'
import useCartStore from '@/store/cartStore'
import useWishlistStore from '@/store/wishlistStore'
import toast from 'react-hot-toast'

// Swatch colours for the colour names used in the catalogue. Unknown names
// fall back to a neutral grey dot (the name still shows on hover).
const SWATCHES = {
  'black': '#1c1c1c', 'charcoal': '#3d3d3d', 'navy': '#1f2a44', 'royal blue': '#2747a8', 'cobalt blue': '#1f4fbf',
  'teal': '#1d6b6b', 'olive': '#6b6b2e', 'forest green': '#234d2c', 'burgundy': '#6d1a2a',
  'dark brown': '#4a2c1d', 'brown': '#6b4226', 'cognac': '#9a4f22', 'tan': '#c08552', 'caramel': '#b6763d',
  'nude': '#d9b99b', 'blush': '#e8b8b0', 'blush pink': '#efb7c0', 'champagne gold': '#d8c08a',
  'white': '#f7f7f5', 'ivory': '#f3ecdc', 'beige': '#d8c6a8', 'grey': '#9a9a9a', 'red': '#b3261e',
}
const swatch = (name) => SWATCHES[String(name).toLowerCase()] ?? '#b9b3ad'

// "BEST SELLER" → "Best seller"
const badgeText = (b) => b.charAt(0) + b.slice(1).toLowerCase()

export default function ProductCard({ product }) {
  const addItem = useCartStore((s) => s.addItem)
  const inWishlist = useWishlistStore((s) => s.isInWishlist(product.id))
  const toggleWishlist = useWishlistStore((s) => s.toggleItem)

  const soldOut = product.stock === 0
  const onSale = product.originalPrice > product.price
  const colors = (product.colors ?? []).slice(0, 5)

  const handleAddToCart = (e) => {
    e.preventDefault()
    addItem(product, 1)
    toast.success(`${product.name} added to cart`, { style: { fontFamily: 'Jost, sans-serif', fontSize: '13px' } })
  }

  const handleToggleWishlist = (e) => {
    e.preventDefault()
    const added = toggleWishlist(product)
    toast(added ? 'Saved to wishlist' : 'Removed from wishlist', { style: { fontFamily: 'Jost, sans-serif', fontSize: '13px' } })
  }

  const imgs = product.images || []
  const primaryImage = imgs[0] || null
  const secondaryImage = imgs[1] || imgs[0] || null

  return (
    <Link to={`/products/${product.slug}`} className="group block">
      <div className="product-card-wrap">
        {/* Image — second photo on hover */}
        <div className="relative overflow-hidden aspect-square bg-gradient-to-b from-white to-[#ebe8e4]">
          {!primaryImage && (
            <div className="absolute inset-0 flex items-center justify-center">
              <span className="text-[10px] tracking-luxury font-sans uppercase text-brown-mid">No Image</span>
            </div>
          )}
          {primaryImage && (
            <img src={primaryImage} alt={product.name} className="product-img-primary absolute inset-0 w-full h-full object-cover" loading="lazy" />
          )}
          {secondaryImage && secondaryImage !== primaryImage && (
            <img src={secondaryImage} alt="" className="product-img-secondary absolute inset-0 w-full h-full object-cover" loading="lazy" />
          )}

          {product.badge && (
            <span className="absolute top-2 left-2 z-10 bg-white/95 px-1.5 py-0.5 text-[10px] font-sans font-normal text-brown leading-tight">
              {badgeText(product.badge)}
            </span>
          )}

          {/* Wishlist + quick add */}
          <div className="absolute top-2 right-2 z-10 flex flex-col items-center gap-1.5">
            <button
              onClick={handleToggleWishlist}
              className="w-7 h-7 flex items-center justify-center text-brown hover:scale-110 transition-transform"
              aria-label={inWishlist ? 'Remove from wishlist' : 'Add to wishlist'}
            >
              <Heart size={17} strokeWidth={1.4} fill={inWishlist ? '#2C1810' : 'none'} />
            </button>
            {!soldOut && (
              <button
                onClick={handleAddToCart}
                className="w-6 h-6 rounded-full bg-[#6f6a66]/85 text-white flex items-center justify-center hover:bg-brown transition-colors"
                aria-label={`Add ${product.name} to cart`}
                title="Quick add"
              >
                <Plus size={13} strokeWidth={2} />
              </button>
            )}
          </div>

          {soldOut && (
            <div className="absolute inset-x-0 bottom-0 z-10 bg-white/85 py-1.5 text-center">
              <span className="text-[10px] tracking-luxury font-sans text-brown uppercase">Sold Out</span>
            </div>
          )}
        </div>

        {/* Name, price, colours — centred */}
        <div className="pt-3 pb-1 px-1 text-center">
          <h3 className="font-sans text-[12px] sm:text-[13px] font-normal text-brown leading-snug line-clamp-2">{product.name}</h3>
          <p className="mt-2 text-[12px] font-sans">
            {onSale && <span className="text-brown-mid/80 line-through mr-1.5">{formatCurrency(product.originalPrice)}</span>}
            <span className={onSale ? 'text-[#b3261e]' : 'text-brown'}>{formatCurrency(product.price)}</span>
          </p>
          {colors.length > 1 && (
            <div className="mt-2.5 flex justify-center gap-1.5" aria-label={`Colours: ${colors.join(', ')}`}>
              {colors.map((c) => (
                <span key={c} title={c} className="w-3 h-3 rounded-full ring-1 ring-black/15" style={{ backgroundColor: swatch(c) }} />
              ))}
            </div>
          )}
        </div>
      </div>
    </Link>
  )
}
