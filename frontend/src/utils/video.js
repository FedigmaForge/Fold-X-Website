// Product video links → how to play and preview them. Mirrors the server's
// checks in backend/src/lib/videos.js.

const YOUTUBE = /^https?:\/\/(?:www\.|m\.)?(?:youtube\.com\/(?:watch\?(?:.*&)?v=|shorts\/|embed\/)|youtu\.be\/)([A-Za-z0-9_-]{11})/
const VIMEO = /^https?:\/\/(?:www\.|player\.)?vimeo\.com\/(?:video\/)?(\d{6,12})/
const FILE = /^https?:\/\/[^\s?#]+\.(mp4|webm|mov|m4v)(?:[?#].*)?$/i

// → { kind: 'youtube'|'vimeo'|'file', url, embedUrl?, thumbnail? } or null
export function parseVideo(url) {
  const u = String(url ?? '').trim()
  let m
  if ((m = u.match(YOUTUBE))) {
    return {
      kind: 'youtube',
      url: u,
      embedUrl: `https://www.youtube-nocookie.com/embed/${m[1]}?rel=0&modestbranding=1`,
      thumbnail: `https://i.ytimg.com/vi/${m[1]}/hqdefault.jpg`,
    }
  }
  if ((m = u.match(VIMEO))) {
    return { kind: 'vimeo', url: u, embedUrl: `https://player.vimeo.com/video/${m[1]}?dnt=1`, thumbnail: null }
  }
  if (FILE.test(u)) return { kind: 'file', url: u, thumbnail: null }
  return null
}

// Product videos that can actually be played, in order
export const playableVideos = (product) =>
  (Array.isArray(product?.videos) ? product.videos : [])
    .map((v) => ({ title: v.title || '', ...parseVideo(v.url) }))
    .filter((v) => v.kind)
