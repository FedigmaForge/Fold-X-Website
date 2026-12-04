import { Play } from 'lucide-react'

// Plays one product video (see utils/video.js) filling its parent.
export function VideoPlayer({ video, autoPlay = false, title }) {
  if (video.kind === 'file') {
    return (
      <video
        key={video.url}
        src={video.url}
        controls
        playsInline
        autoPlay={autoPlay}
        preload="metadata"
        className="absolute inset-0 w-full h-full object-contain bg-black"
      >
        Your browser can’t play this video.
      </video>
    )
  }
  return (
    <iframe
      key={video.embedUrl}
      src={`${video.embedUrl}${autoPlay ? '&autoplay=1' : ''}`}
      title={title || video.title || 'Product video'}
      allow="accelerometer; autoplay; encrypted-media; gyroscope; picture-in-picture; fullscreen"
      allowFullScreen
      loading="lazy"
      className="absolute inset-0 w-full h-full border-0 bg-black"
    />
  )
}

// Still preview with a play badge. Uploaded files show their first frame;
// Vimeo (no public thumbnail without an API call) falls back to `fallback`.
export function VideoThumb({ video, fallback, size = 'md' }) {
  const badge = size === 'sm' ? 'w-7 h-7' : 'w-12 h-12'
  const icon = size === 'sm' ? 12 : 20
  return (
    <span className="absolute inset-0 block bg-brown">
      {video.thumbnail ? (
        <img src={video.thumbnail} alt="" className="w-full h-full object-cover" loading="lazy" />
      ) : video.kind === 'file' ? (
        // #t= asks the browser for a frame slightly in, which is rarely black
        <video src={`${video.url}#t=0.5`} preload="metadata" muted playsInline className="w-full h-full object-cover pointer-events-none" />
      ) : fallback ? (
        <img src={fallback} alt="" className="w-full h-full object-cover opacity-80" loading="lazy" />
      ) : null}
      <span className="absolute inset-0 bg-black/20" />
      <span className={`absolute inset-0 m-auto ${badge} rounded-full bg-white/90 text-brown flex items-center justify-center shadow`}>
        <Play size={icon} className="ml-0.5" fill="currentColor" />
      </span>
    </span>
  )
}
