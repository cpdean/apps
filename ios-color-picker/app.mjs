// wires the page up: camera into the video or a chosen photo, finger drags pick a pixel with a loupe
import { colorMask, maskRgba } from './outline.mjs'
import { cameraConstraints, shownRect, photoSize, pixelAt, screenPoint, loupeCells, loupeCenter, hex, closestNamed, complement, triad } from './picker.mjs'

const video = document.getElementById('feed')
const status = document.getElementById('status')
const stage = document.getElementById('stage')
const overlay = document.getElementById('overlay')
const ctx = overlay.getContext('2d')
const swatches = document.getElementById('swatches')
const pickedSquare = document.getElementById('picked')
const closestSquare = document.getElementById('closest')
const nameLabel = document.getElementById('name')
const complementSquare = document.getElementById('complement')
const triadSquares = [document.getElementById('triadA'), document.getElementById('triadB')]
const photo = document.getElementById('photo')
const photoFile = document.getElementById('photo-file')
const useCamera = document.getElementById('use-camera')
const sources = document.getElementById('sources')

// grabs a frame so pixels can be read, only the few around the pick get copied out
const grab = document.createElement('canvas').getContext('2d', { willReadFrequently: true })

const LOUPE = 120, GAP = 40, CELLS = 13
const OUTLINE_EDGE = 640 // long edge of the frame copy the outline works from
const OUTLINE_EVERY = 1000 // ms between outline updates once the finger is up, so it follows the camera
const OUTLINE_EVERY_DRAGGING = 200
const PHOTO_EDGE = 2048 // big phone photos get shrunk to this long edge on load

// frame copy for the outline, plus the last outline drawn into its own canvas
const shrunk = document.createElement('canvas').getContext('2d', { willReadFrequently: true })
const maskCtx = document.createElement('canvas').getContext('2d')
let mask = null // { color: hex it was made for, made: time }

let source = 'camera' // or 'photo'

const state = {
  pixel: null, // picked pixel in frame coords
  color: null, // picked color, follows the feed while the finger is down, sticks after
  dragging: false,
  finger: null,
}

async function startCamera() {
  if (!navigator.mediaDevices?.getUserMedia) {
    status.textContent = 'this browser has no camera access here (needs https)'
    return
  }
  try {
    const stream = await navigator.mediaDevices.getUserMedia(cameraConstraints())
    // a photo got picked while the camera was still starting
    if (source === 'photo') { stream.getTracks().forEach((t) => t.stop()); return }
    video.srcObject = stream
    status.textContent = ''
  } catch (err) {
    status.textContent = `camera didn't start: ${err.message}`
  }
}

function stopCamera() {
  video.srcObject?.getTracks().forEach((t) => t.stop())
  video.srcObject = null
}

// what pixels get read from, the live video or the loaded photo
function picture() {
  return source === 'photo' ? photo : video
}

function frameSize() {
  if (source === 'photo') return { width: photo.width, height: photo.height }
  return { width: video.videoWidth, height: video.videoHeight }
}

// a new picture starts with nothing picked
function forgetPick() {
  state.pixel = null
  state.color = null
  state.dragging = false
  mask = null
  shown = null
  lastCells = null
  swatches.setAttribute('data-empty', '')
}

async function showPhoto(file) {
  const url = URL.createObjectURL(file)
  try {
    const img = new Image()
    img.src = url
    await img.decode() // the browser turns it upright from the photo's rotation info
    const size = photoSize({ width: img.naturalWidth, height: img.naturalHeight }, PHOTO_EDGE)
    photo.width = size.width
    photo.height = size.height
    photo.getContext('2d').drawImage(img, 0, 0, size.width, size.height)
  } catch {
    status.textContent = "couldn't open that photo"
    return
  } finally {
    URL.revokeObjectURL(url)
  }
  stopCamera()
  source = 'photo'
  forgetPick()
  status.textContent = ''
  video.hidden = true
  photo.hidden = false
  useCamera.hidden = false
}

function backToCamera() {
  source = 'camera'
  forgetPick()
  photo.hidden = true
  video.hidden = false
  useCamera.hidden = true
  status.textContent = 'starting camera…'
  startCamera()
}

photoFile.addEventListener('change', () => {
  const file = photoFile.files[0]
  photoFile.value = '' // so picking the same photo again still fires
  if (file) showPhoto(file)
})
useCamera.addEventListener('click', backToCamera)
// taps on the buttons shouldn't pick a color under them
sources.addEventListener('pointerdown', (e) => e.stopPropagation())

function boxSize() {
  return { width: stage.clientWidth, height: stage.clientHeight }
}

// reads the cells around a pixel from the current frame
function sample(pixel) {
  const frame = frameSize()
  if (!frame.width) return null
  grab.canvas.width = frame.width
  grab.canvas.height = frame.height
  grab.drawImage(picture(), 0, 0)
  const half = Math.floor(CELLS / 2)
  const x0 = Math.max(0, pixel.x - half), y0 = Math.max(0, pixel.y - half)
  const w = Math.min(frame.width, pixel.x + half + 1) - x0
  const h = Math.min(frame.height, pixel.y + half + 1) - y0
  const data = grab.getImageData(x0, y0, w, h).data
  const colorAt = (x, y) => {
    const i = ((y - y0) * w + (x - x0)) * 4
    return { r: data[i] / 255, g: data[i + 1] / 255, b: data[i + 2] / 255 }
  }
  return { cells: loupeCells(colorAt, pixel, CELLS, frame), color: colorAt(pixel.x, pixel.y) }
}

function pick(point) {
  const frame = frameSize()
  if (!frame.width) return
  state.pixel = pixelAt(point, shownRect(source, frame, boxSize()), frame.width, frame.height)
}

function localPoint(e) {
  const r = stage.getBoundingClientRect()
  return { x: e.clientX - r.left, y: e.clientY - r.top }
}

stage.addEventListener('pointerdown', (e) => {
  stage.setPointerCapture(e.pointerId)
  state.dragging = true
  pick(localPoint(e))
})
stage.addEventListener('pointermove', (e) => {
  if (state.dragging) pick(localPoint(e))
})
for (const end of ['pointerup', 'pointercancel']) {
  stage.addEventListener(end, () => { state.dragging = false })
}

let lastCells = null

function draw(now) {
  const box = boxSize(), dpr = devicePixelRatio
  if (overlay.width !== box.width * dpr || overlay.height !== box.height * dpr) {
    overlay.width = box.width * dpr
    overlay.height = box.height * dpr
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  ctx.clearRect(0, 0, box.width, box.height)

  const frame = frameSize()
  if (state.pixel && frame.width) {
    if (state.dragging) {
      const s = sample(state.pixel)
      if (s) { state.color = s.color; lastCells = s.cells; showColors() }
    }
    const rect = shownRect(source, frame, box)
    updateOutline(now)
    drawOutline(rect, now)
    const point = screenPoint(state.pixel, rect, frame.width, frame.height)
    drawMarker(point)
    if (state.dragging && lastCells) drawLoupe(loupeCenter(point, box, LOUPE, GAP), lastCells)
  }
  requestAnimationFrame(draw)
}

let shown = null

// fills the squares under the picture, only touches the dom when the color changes
function showColors() {
  const code = hex(state.color)
  if (code === shown) return
  shown = code
  swatches.removeAttribute('data-empty')
  pickedSquare.style.background = code
  const closest = closestNamed(state.color)
  closestSquare.style.background = hex(closest.rgb)
  nameLabel.textContent = closest.name
  complementSquare.style.background = hex(complement(state.color))
  triad(state.color).forEach((c, i) => { triadSquares[i].style.background = hex(c) })
}

// redoes the outline of the shape under the pick from the current frame
function updateOutline(now) {
  const frame = frameSize()
  if (!state.pixel || !state.color || !frame.width) return
  const code = hex(state.color)
  const wait = state.dragging ? OUTLINE_EVERY_DRAGGING : OUTLINE_EVERY
  const fresh = mask && mask.color === code && mask.pixel === `${state.pixel.x},${state.pixel.y}`
  if (fresh && now - mask.made < wait) return
  if (mask && !fresh && now - mask.made < OUTLINE_EVERY_DRAGGING) return

  const scale = OUTLINE_EDGE / Math.max(frame.width, frame.height)
  const w = Math.round(frame.width * scale), h = Math.round(frame.height * scale)
  shrunk.canvas.width = w
  shrunk.canvas.height = h
  shrunk.drawImage(picture(), 0, 0, w, h)
  const pic = shrunk.getImageData(0, 0, w, h)
  const seed = { x: Math.floor(state.pixel.x * scale), y: Math.floor(state.pixel.y * scale) }
  const m = colorMask(pic, state.color, seed)
  maskCtx.canvas.width = m.width
  maskCtx.canvas.height = m.height
  maskCtx.putImageData(new ImageData(maskRgba(m), m.width, m.height), 0, 0)
  // the mask covers the frame copy, which may be a few pixels narrower after shrinking by blocks
  mask = { color: code, pixel: `${state.pixel.x},${state.pixel.y}`, made: now, coverW: m.width / w, coverH: m.height / h }
}

// pulses so it stands out from the picture under it. an outline made for an older pick stays hidden
function drawOutline(rect, now) {
  if (!mask || !state.color || mask.color !== hex(state.color)) return
  ctx.save()
  ctx.globalAlpha = 0.25 + 0.75 * (0.5 + 0.5 * Math.sin(now / 1200 * Math.PI * 2))
  ctx.imageSmoothingEnabled = false
  ctx.drawImage(maskCtx.canvas, rect.x, rect.y, rect.width * mask.coverW, rect.height * mask.coverH)
  ctx.restore()
}

function drawMarker(p) {
  ctx.lineWidth = 4
  ctx.strokeStyle = 'rgba(0,0,0,0.6)'
  ctx.beginPath(); ctx.arc(p.x, p.y, 11, 0, Math.PI * 2); ctx.stroke()
  ctx.lineWidth = 2
  ctx.strokeStyle = '#fff'
  ctx.stroke()
}

function drawLoupe(c, cells) {
  const r = LOUPE / 2, cell = LOUPE / CELLS, half = Math.floor(CELLS / 2)
  ctx.save()
  ctx.beginPath(); ctx.arc(c.x, c.y, r, 0, Math.PI * 2); ctx.clip()
  cells.forEach((col, i) => {
    ctx.fillStyle = css(col)
    ctx.fillRect(c.x - r + (i % CELLS) * cell, c.y - r + Math.floor(i / CELLS) * cell, cell + 0.5, cell + 0.5)
  })
  const mx = c.x - r + half * cell, my = c.y - r + half * cell
  ctx.lineWidth = 2; ctx.strokeStyle = '#000'; ctx.strokeRect(mx - 1, my - 1, cell + 2, cell + 2)
  ctx.lineWidth = 1.5; ctx.strokeStyle = '#fff'; ctx.strokeRect(mx, my, cell, cell)
  ctx.restore()
  ctx.lineWidth = 3; ctx.strokeStyle = '#fff'
  ctx.beginPath(); ctx.arc(c.x, c.y, r, 0, Math.PI * 2); ctx.stroke()
}

function css(c) {
  return `rgb(${Math.round(c.r * 255)} ${Math.round(c.g * 255)} ${Math.round(c.b * 255)})`
}

startCamera()
requestAnimationFrame(draw)
