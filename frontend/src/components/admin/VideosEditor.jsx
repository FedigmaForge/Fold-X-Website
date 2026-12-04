import { useRef, useState } from 'react'
import { Upload, Link2, Trash2, ArrowUp, ArrowDown, Play } from 'lucide-react'
import toast from 'react-hot-toast'
import { uploadVideo } from '@/services/api'
import { parseVideo } from '@/utils/video'

const MAX_VIDEOS = 6
const MAX_MB = 100

const KIND_LABEL = { youtube: 'YouTube', vimeo: 'Vimeo', file: 'Video file' }

// Product videos: upload a file or paste a YouTube / Vimeo link.
// value = [{ url, title }]
export default function VideosEditor({ value = [], onChange }) {
  const [link, setLink] = useState('')
  const [uploading, setUploading] = useState(false)
  const fileRef = useRef(null)
  const full = value.length >= MAX_VIDEOS

  const add = (url) => onChange([...value, { url, title: '' }])
  const update = (i, patch) => onChange(value.map((v, x) => (x === i ? { ...v, ...patch } : v)))
  const move = (i, d) => {
    const next = [...value]
    ;[next[i], next[i + d]] = [next[i + d], next[i]]
    onChange(next)
  }

  const addLink = () => {
    const url = link.trim()
    if (!parseVideo(url)) {
      toast.error('Paste a YouTube or Vimeo link, or a direct .mp4 / .webm / .mov link')
      return
    }
    add(url)
    setLink('')
  }

  const onFile = async (e) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    if (file.size > MAX_MB * 1024 * 1024) {
      toast.error(`Videos must be ${MAX_MB} MB or smaller — compress it, or upload it to YouTube and paste the link`)
      return
    }
    setUploading(true)
    try {
      const { url } = await uploadVideo(file)
      add(url)
      toast.success('Video uploaded — save the product to publish it')
    } catch (err) {
      toast.error(err.message || 'Upload failed')
    } finally {
      setUploading(false)
    }
  }

  return (
    <div className="space-y-3">
      {value.map((v, i) => {
        const parsed = parseVideo(v.url)
        return (
          <div key={`${v.url}-${i}`} className="border border-gray-100 rounded-xl p-3 space-y-2">
            <div className="flex items-center gap-2">
              <span className="w-8 h-8 rounded-lg bg-gray-100 flex items-center justify-center shrink-0">
                <Play size={14} className="text-gray-500" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-xs font-medium text-gray-700">{KIND_LABEL[parsed?.kind] ?? 'Unrecognised link'}</p>
                <a href={v.url} target="_blank" rel="noopener noreferrer" className="block text-[11px] text-gray-400 truncate hover:text-violet-600">{v.url}</a>
              </div>
              <button type="button" onClick={() => move(i, -1)} disabled={i === 0} className="p-1 text-gray-400 hover:text-gray-700 disabled:opacity-30" aria-label="Move up"><ArrowUp size={14} /></button>
              <button type="button" onClick={() => move(i, 1)} disabled={i === value.length - 1} className="p-1 text-gray-400 hover:text-gray-700 disabled:opacity-30" aria-label="Move down"><ArrowDown size={14} /></button>
              <button type="button" onClick={() => onChange(value.filter((_, x) => x !== i))} className="p-1 text-gray-400 hover:text-red-600" aria-label="Remove video"><Trash2 size={14} /></button>
            </div>
            <input
              value={v.title ?? ''}
              maxLength={80}
              onChange={(e) => update(i, { title: e.target.value })}
              placeholder="Caption (optional), e.g. What fits inside"
              className="w-full border border-gray-200 rounded-lg px-3 py-2 text-xs outline-none focus:border-violet-400"
            />
          </div>
        )
      })}

      {!full && (
        <>
          <div className="flex gap-2">
            <input
              value={link}
              onChange={(e) => setLink(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addLink() } }}
              placeholder="Paste a YouTube or Vimeo link"
              className="flex-1 min-w-0 border border-gray-200 rounded-xl px-3 py-2.5 text-sm outline-none focus:border-violet-400"
            />
            <button type="button" onClick={addLink} disabled={!link.trim()} className="inline-flex items-center gap-1.5 px-3 rounded-xl border border-gray-200 text-sm text-gray-600 hover:border-violet-400 disabled:opacity-40">
              <Link2 size={14} /> Add
            </button>
          </div>
          <input ref={fileRef} type="file" accept="video/mp4,video/webm,video/quicktime,.mp4,.webm,.mov" onChange={onFile} className="hidden" />
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            disabled={uploading}
            className="w-full inline-flex items-center justify-center gap-2 py-3 border-2 border-dashed border-gray-200 rounded-xl text-sm text-gray-500 hover:border-violet-400 hover:text-violet-600 disabled:opacity-60"
          >
            <Upload size={14} /> {uploading ? 'Uploading… (large videos take a while)' : `Upload a video (MP4, WEBM or MOV, up to ${MAX_MB} MB)`}
          </button>
        </>
      )}
      <p className="text-xs text-gray-400">
        Shown after the photos in the gallery and in a “Videos” tab on the product page. Up to {MAX_VIDEOS}.
        For long or high-quality videos, YouTube links load faster for shoppers.
      </p>
    </div>
  )
}
