import { useEffect } from 'react'

// Sets the page <title>, <meta name="description">, the link-preview tags
// (Open Graph / Twitter: shown when a page is shared on WhatsApp, Facebook…)
// and optionally robots=noindex while a page is mounted, restoring the previous
// values afterwards. Pass a null title to leave everything alone (e.g. while
// the page's data is still loading).
//
// options: { image, noindex, type }

function upsertMeta(attr, key, value) {
  let tag = document.head.querySelector(`meta[${attr}="${key}"]`)
  const created = !tag
  if (!tag) {
    tag = document.createElement('meta')
    tag.setAttribute(attr, key)
    document.head.appendChild(tag)
  }
  const prev = tag.getAttribute('content')
  tag.setAttribute('content', value)
  return () => {
    if (created) tag.remove()
    else if (prev !== null) tag.setAttribute('content', prev)
  }
}

export default function useDocumentMeta(title, description, { image, noindex = false, type = 'website' } = {}) {
  useEffect(() => {
    if (!title) return
    const prevTitle = document.title
    const desc = description ? description.replace(/\s+/g, ' ').trim().slice(0, 170) : null
    const undo = []

    document.title = title
    if (desc) undo.push(upsertMeta('name', 'description', desc))
    undo.push(upsertMeta('property', 'og:title', title))
    undo.push(upsertMeta('property', 'og:type', type))
    undo.push(upsertMeta('property', 'og:url', window.location.href))
    if (desc) undo.push(upsertMeta('property', 'og:description', desc))
    if (image) {
      undo.push(upsertMeta('property', 'og:image', image))
      undo.push(upsertMeta('name', 'twitter:image', image))
    }
    undo.push(upsertMeta('name', 'twitter:card', image ? 'summary_large_image' : 'summary'))
    undo.push(upsertMeta('name', 'twitter:title', title))
    if (noindex) undo.push(upsertMeta('name', 'robots', 'noindex, nofollow'))

    return () => {
      document.title = prevTitle
      undo.reverse().forEach((fn) => fn())
    }
  }, [title, description, image, noindex, type])
}
