import { Link } from 'react-router-dom'
import useDocumentMeta from '@/utils/useDocumentMeta'

// Any address the site doesn't know. Marked noindex so search engines drop it.
export default function NotFoundPage() {
  useDocumentMeta('Page not found · FoldX', 'This page doesn’t exist.', { noindex: true })
  return (
    <div className="max-w-xl mx-auto px-6 py-28 text-center">
      <p className="text-[11px] tracking-luxury font-sans uppercase text-brown-mid">Error 404</p>
      <h1 className="mt-3 font-serif text-4xl text-brown font-light">We couldn’t find that page</h1>
      <p className="mt-4 text-sm font-sans font-light text-brown-mid">The link may be old, or the bag may no longer be in our collection.</p>
      <div className="mt-8 flex flex-wrap justify-center gap-4">
        <Link to="/" className="btn-brand-primary">Go to the homepage</Link>
        <Link to="/products" className="btn-brand-ghost">Browse all bags</Link>
      </div>
    </div>
  )
}
