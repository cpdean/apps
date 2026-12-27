// outline of the shape under the picked spot, same steps as ColorMask in the ios app.
// pictures here are { width, height, data } with rgba bytes, like canvas ImageData
import { toHSB, toLab } from './picker.mjs'

export const SHRINK = 4
const OUTLINE = 2 // pixels thick
const HUE_RANGE = 15 // degrees either side
const MIN_SATURATION = 0.15
const MIN_BRIGHTNESS = 0.12
const MIN_SATURATION_SHARE = 0.5 // of the target's saturation
const GRAY_TOLERANCE = 12 // lab distance

// smaller copy where each n by n block becomes its average color, which also blurs away grain
export function averaged(pic, n) {
  const w = Math.max(1, Math.floor(pic.width / n)), h = Math.max(1, Math.floor(pic.height / n))
  const data = new Uint8ClampedArray(w * h * 4)
  for (let by = 0; by < h; by++) {
    for (let bx = 0; bx < w; bx++) {
      let r = 0, g = 0, b = 0, count = 0
      for (let y = by * n; y < Math.min((by + 1) * n, pic.height); y++) {
        for (let x = bx * n; x < Math.min((bx + 1) * n, pic.width); x++) {
          const i = (y * pic.width + x) * 4
          r += pic.data[i]; g += pic.data[i + 1]; b += pic.data[i + 2]
          count++
        }
      }
      const o = (by * w + bx) * 4
      data[o] = r / count; data[o + 1] = g / count; data[o + 2] = b / count; data[o + 3] = 255
    }
  }
  return { width: w, height: h, data }
}

// same hue means same color here, so the shady and sunny side of a thing join up.
// grays and near blacks have no real hue, those match by how close they look instead
export function similar(c, target) {
  const t = toHSB(target)
  if (t.s < MIN_SATURATION || t.v < MIN_BRIGHTNESS) {
    const a = toLab(c), b = toLab(target)
    return (a.l - b.l) ** 2 + (a.a - b.a) ** 2 + (a.b - b.b) ** 2 < GRAY_TOLERANCE ** 2
  }
  const h = toHSB(c)
  if (h.s < MIN_SATURATION || h.v < MIN_BRIGHTNESS) return false
  // a washed out pixel with the right hue is usually a tinted gray, not the thing
  if (h.s < t.s * MIN_SATURATION_SHARE) return false
  const d = Math.abs(h.h - t.h)
  return Math.min(d, 360 - d) <= HUE_RANGE
}

// grows a shape from one spot over touching matches (up, down, left, right).
// reach: when the spot itself misses, start from the closest match this many pixels away
export function flood(matches, width, height, seed, reach = 2) {
  const region = new Array(matches.length).fill(false)
  const start = nearest(matches, width, height, seed, reach)
  if (start === null) return region
  const stack = [start]
  region[start] = true
  while (stack.length) {
    const i = stack.pop(), x = i % width, y = Math.floor(i / width)
    for (const [nx, ny] of [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]]) {
      if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue
      const n = ny * width + nx
      if (matches[n] && !region[n]) { region[n] = true; stack.push(n) }
    }
  }
  return region
}

function nearest(matches, width, height, seed, reach) {
  let best = null, bestD = Infinity
  for (let y = Math.max(0, seed.y - reach); y <= Math.min(height - 1, seed.y + reach); y++) {
    for (let x = Math.max(0, seed.x - reach); x <= Math.min(width - 1, seed.x + reach); x++) {
      if (!matches[y * width + x]) continue
      const d = (x - seed.x) ** 2 + (y - seed.y) ** 2
      if (d < bestD) { bestD = d; best = y * width + x }
    }
  }
  return best
}

// blows a small mask back up. sampling between the small pixels and cutting at halfway
// turns blocky stairs into smoother edges
export function upscale(mask, width, height, s) {
  const bw = width * s, bh = height * s
  const out = new Array(bw * bh).fill(false)
  const at = (x, y) => (mask[Math.min(Math.max(y, 0), height - 1) * width + Math.min(Math.max(x, 0), width - 1)] ? 1 : 0)
  for (let y = 0; y < bh; y++) {
    const v = (y + 0.5) / s - 0.5, y0 = Math.floor(v), fy = v - y0
    for (let x = 0; x < bw; x++) {
      const u = (x + 0.5) / s - 0.5, x0 = Math.floor(u), fx = u - x0
      const top = at(x0, y0) * (1 - fx) + at(x0 + 1, y0) * fx
      const bottom = at(x0, y0 + 1) * (1 - fx) + at(x0 + 1, y0 + 1) * fx
      out[y * bw + x] = top * (1 - fy) + bottom * fy >= 0.5
    }
  }
  return out
}

// the shape under seed (a pixel in pic): matching pixels that touch it, plus the outline around them.
// matching runs on a shrunk, blurred copy so edges come out smooth instead of grainy
export function colorMask(pic, target, seed, shrink = SHRINK) {
  const small = shrink > 1 ? averaged(pic, shrink) : pic
  const hits = new Array(small.width * small.height)
  for (let i = 0; i < hits.length; i++) {
    const d = small.data
    hits[i] = similar({ r: d[i * 4] / 255, g: d[i * 4 + 1] / 255, b: d[i * 4 + 2] / 255 }, target)
  }
  const seedSmall = { x: Math.floor(seed.x / shrink), y: Math.floor(seed.y / shrink) }
  const region = flood(hits, small.width, small.height, seedSmall)
  const matches = shrink > 1 ? upscale(region, small.width, small.height, shrink) : region
  const w = small.width * shrink, h = small.height * shrink

  // a match with a non match close by. off the frame counts as a match so the border isn't outlined
  const hit = (x, y) => x < 0 || y < 0 || x >= w || y >= h || matches[y * w + x]
  const edges = new Array(w * h).fill(false)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (!matches[y * w + x]) continue
      for (let d = 1; d <= OUTLINE; d++) {
        if (!hit(x - d, y) || !hit(x + d, y) || !hit(x, y - d) || !hit(x, y + d)) { edges[y * w + x] = true; break }
      }
    }
  }
  return { width: w, height: h, matches, edges }
}

// rgba for drawing: dashed black and white outline, light diagonal stripes inside, clear elsewhere
export function maskRgba(mask) {
  const out = new Uint8ClampedArray(mask.width * mask.height * 4)
  for (let y = 0; y < mask.height; y++) {
    for (let x = 0; x < mask.width; x++) {
      const i = y * mask.width + x, o = i * 4
      if (mask.edges[i]) {
        const v = (Math.floor(x / 2) + Math.floor(y / 2)) % 2 === 0 ? 255 : 0
        out[o] = v; out[o + 1] = v; out[o + 2] = v; out[o + 3] = 255
      } else if (mask.matches[i] && (x + y) % 6 < 2) {
        out[o] = 255; out[o + 1] = 255; out[o + 2] = 255; out[o + 3] = 200
      }
    }
  }
  return out
}
