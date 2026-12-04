// Smaller rules: product video links, courier status mapping, password safety.
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { parseVideos, videoKind } = require('../src/lib/videos')
const { classify } = require('../src/lib/shipping')
const { isDemoPassword } = require('../src/lib/startupChecks')

test('video links: YouTube, Vimeo and files are accepted; other pages are not', () => {
  assert.equal(videoKind('https://www.youtube.com/watch?v=aqz-KE-bpKQ'), 'youtube')
  assert.equal(videoKind('https://youtu.be/aqz-KE-bpKQ'), 'youtube')
  assert.equal(videoKind('https://www.youtube.com/shorts/aqz-KE-bpKQ'), 'youtube')
  assert.equal(videoKind('https://vimeo.com/123456789'), 'vimeo')
  assert.equal(videoKind('https://cdn.example.com/bag.mp4'), 'file')
  assert.equal(videoKind('https://example.com/page'), null)
  assert.equal(videoKind('javascript:alert(1)'), null)
  assert.throws(() => parseVideos([{ url: 'https://example.com/page' }]), /Video 1/)
  assert.deepEqual(parseVideos([{ url: ' https://youtu.be/aqz-KE-bpKQ ', title: 'Look' }]), [{ url: 'https://youtu.be/aqz-KE-bpKQ', title: 'Look' }])
  assert.equal(parseVideos([]), null)
  assert.equal(parseVideos(undefined), undefined)
  assert.throws(() => parseVideos(new Array(7).fill({ url: 'https://youtu.be/aqz-KE-bpKQ' })), /at most 6/)
})

test('courier statuses map to the right order step', () => {
  assert.equal(classify('PICKED UP'), 'shipped')
  assert.equal(classify('In Transit'), 'shipped')
  assert.equal(classify('OUT FOR DELIVERY'), 'shipped')
  assert.equal(classify('DELIVERED'), 'delivered')
  assert.equal(classify('RTO INITIATED'), 'returning')
  assert.equal(classify('CANCELED'), 'cancelled')
  assert.equal(classify('OUT FOR PICKUP'), null)
  assert.equal(classify('AWB ASSIGNED'), null)
  assert.equal(classify(''), null)
})

test('demo passwords only stop working on a production server', () => {
  const before = process.env.NODE_ENV
  process.env.NODE_ENV = 'development'
  assert.equal(isDemoPassword('admin123'), false)
  process.env.NODE_ENV = 'production'
  assert.equal(isDemoPassword('admin123'), true)
  assert.equal(isDemoPassword('password123'), true)
  assert.equal(isDemoPassword('a-real-strong-password'), false)
  process.env.NODE_ENV = before
})
