import { useEffect } from 'react'
import { useLocation } from 'react-router-dom'

// Google Analytics 4 — off unless VITE_GA_ID (e.g. "G-XXXXXXX") is set in the
// frontend .env at build time. Admin pages are never tracked.
const GA_ID = import.meta.env.VITE_GA_ID
let loaded = false

function load() {
  if (loaded || !GA_ID || typeof window === 'undefined') return
  loaded = true
  window.dataLayer = window.dataLayer || []
  // gtag expects the real `arguments` object, not a rest array
  window.gtag = function gtag() { window.dataLayer.push(arguments) }
  window.gtag('js', new Date())
  // Page views are sent by usePageViews (this is a single-page app)
  window.gtag('config', GA_ID, { send_page_view: false, anonymize_ip: true })
  const s = document.createElement('script')
  s.async = true
  s.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(GA_ID)}`
  document.head.appendChild(s)
}

export function trackEvent(name, params = {}) {
  if (GA_ID && window.gtag) window.gtag('event', name, params)
}

// Mounted once inside the router: one page_view per route change
export function usePageViews() {
  const location = useLocation()
  useEffect(() => {
    if (!GA_ID || location.pathname.startsWith('/admin')) return
    load()
    window.gtag('event', 'page_view', { page_path: location.pathname + location.search, page_title: document.title })
  }, [location.pathname, location.search])
}
