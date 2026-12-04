const { HttpError } = require('../middleware/errorHandler')

// Product videos: [{ url, title }]. A url is either a video file (uploaded
// through /api/admin/upload/video, or any https .mp4/.webm/.mov) or a
// YouTube / Vimeo page link. Anything else is refused, so the storefront only
// ever embeds known players or plays a plain video file.

const MAX_VIDEOS = 6

const YOUTUBE = /^https?:\/\/(?:www\.|m\.)?(?:youtube\.com\/(?:watch\?(?:.*&)?v=|shorts\/|embed\/)|youtu\.be\/)([A-Za-z0-9_-]{11})/
const VIMEO = /^https?:\/\/(?:www\.|player\.)?vimeo\.com\/(?:video\/)?(\d{6,12})/
const FILE = /^https?:\/\/[^\s?#]+\.(mp4|webm|mov|m4v)(?:[?#].*)?$/i

function videoKind(url) {
  if (YOUTUBE.test(url)) return 'youtube'
  if (VIMEO.test(url)) return 'vimeo'
  if (FILE.test(url)) return 'file'
  return null
}

// undefined → leave unchanged; null / [] → no videos
function parseVideos(value) {
  if (value === undefined) return undefined
  if (value === null || value === '') return null
  if (!Array.isArray(value)) throw new HttpError(400, 'Videos must be a list')
  if (value.length > MAX_VIDEOS) throw new HttpError(400, `A product can have at most ${MAX_VIDEOS} videos`)
  const out = value.map((v, i) => {
    const url = String((typeof v === 'string' ? v : v?.url) ?? '').trim()
    const title = String((typeof v === 'string' ? '' : v?.title) ?? '').trim().slice(0, 80)
    if (!url) throw new HttpError(400, `Video ${i + 1} has no link`)
    if (url.length > 500) throw new HttpError(400, `Video ${i + 1} link is too long`)
    if (!videoKind(url)) {
      throw new HttpError(400, `Video ${i + 1}: use an uploaded video, a YouTube or Vimeo link, or a direct .mp4/.webm/.mov link`)
    }
    return { url, title }
  })
  return out.length ? out : null
}

module.exports = { parseVideos, videoKind, MAX_VIDEOS }
