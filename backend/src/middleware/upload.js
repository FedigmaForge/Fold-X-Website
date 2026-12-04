const path = require('path')
const crypto = require('crypto')
const multer = require('multer')

const UPLOAD_DIR = path.resolve(__dirname, '../../uploads')

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, UPLOAD_DIR),
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase()
    cb(null, `${Date.now()}-${crypto.randomBytes(6).toString('hex')}${ext}`)
  },
})

const ALLOWED_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif'])

function fileFilter(req, file, cb) {
  if (!ALLOWED_TYPES.has(file.mimetype)) {
    return cb(new Error('Only JPEG, PNG, WEBP or GIF images are allowed'))
  }
  cb(null, true)
}

const upload = multer({
  storage,
  fileFilter,
  limits: { fileSize: 8 * 1024 * 1024 }, // 8MB
})

// Product videos: larger files, video formats only
const VIDEO_TYPES = new Set(['video/mp4', 'video/webm', 'video/quicktime', 'video/x-m4v'])
const VIDEO_MAX_MB = 100

const uploadVideo = multer({
  storage,
  fileFilter: (req, file, cb) => (VIDEO_TYPES.has(file.mimetype)
    ? cb(null, true)
    : cb(new Error('Only MP4, WEBM or MOV videos are allowed'))),
  limits: { fileSize: VIDEO_MAX_MB * 1024 * 1024 },
})

module.exports = { upload, uploadVideo, UPLOAD_DIR, VIDEO_MAX_MB }
