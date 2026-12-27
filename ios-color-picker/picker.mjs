// plain logic for the web picker, no dom, so node can test it

// back camera when there is one, never the mic
export function cameraConstraints() {
  return { audio: false, video: { facingMode: { ideal: 'environment' } } }
}

// where an aspect fit frame lands inside a box, same as object-fit: contain
export function fittedRect(frame, box) {
  if (!frame.width || !frame.height) return { x: 0, y: 0, width: 0, height: 0 }
  const scale = Math.min(box.width / frame.width, box.height / frame.height)
  const width = frame.width * scale, height = frame.height * scale
  return { x: (box.width - width) / 2, y: (box.height - height) / 2, width, height }
}

// where a frame lands when it fills a box, same as object-fit: cover. the extra hangs off the edges
export function filledRect(frame, box) {
  if (!frame.width || !frame.height) return { x: 0, y: 0, width: 0, height: 0 }
  const scale = Math.max(box.width / frame.width, box.height / frame.height)
  const width = frame.width * scale, height = frame.height * scale
  return { x: (box.width - width) / 2, y: (box.height - height) / 2, width, height }
}

// a photo shows whole, the camera fills the box
export function shownRect(source, frame, box) {
  return source === 'photo' ? fittedRect(frame, box) : filledRect(frame, box)
}

// size to shrink a photo to so its long edge is at most maxEdge
export function photoSize(frame, maxEdge) {
  const scale = Math.min(1, maxEdge / Math.max(frame.width, frame.height))
  return { width: Math.round(frame.width * scale), height: Math.round(frame.height * scale) }
}

// screen point to frame pixel, points off the picture snap to the nearest edge
export function pixelAt(point, fitted, pixelWidth, pixelHeight) {
  const u = (point.x - fitted.x) / fitted.width
  const v = (point.y - fitted.y) / fitted.height
  return {
    x: clamp(Math.floor(u * pixelWidth), 0, pixelWidth - 1),
    y: clamp(Math.floor(v * pixelHeight), 0, pixelHeight - 1),
  }
}

// center of a pixel on screen
export function screenPoint(pixel, fitted, pixelWidth, pixelHeight) {
  return {
    x: fitted.x + (pixel.x + 0.5) / pixelWidth * fitted.width,
    y: fitted.y + (pixel.y + 0.5) / pixelHeight * fitted.height,
  }
}

// cells x cells colors around center, row by row. edge pixels repeat past the frame
export function loupeCells(colorAt, center, cells, frame) {
  const half = Math.floor(cells / 2)
  const out = []
  for (let row = 0; row < cells; row++) {
    for (let col = 0; col < cells; col++) {
      out.push(colorAt(
        clamp(center.x + col - half, 0, frame.width - 1),
        clamp(center.y + row - half, 0, frame.height - 1),
      ))
    }
  }
  return out
}

// above the finger. too close to the top for that, it goes beside the finger instead,
// left unless that runs off the left edge, with its top edge a bit below the finger
export function loupeCenter(point, box, diameter, gap, drop = 12) {
  const r = diameter / 2
  const y = point.y - gap - r
  if (y - r >= 0) return { x: clamp(point.x, r, box.width - r), y }
  const left = point.x - gap - r
  return { x: left - r >= 0 ? left : point.x + gap + r, y: point.y + drop + r }
}

function clamp(v, lo, hi) {
  return Math.min(Math.max(v, lo), hi)
}

// #RRGGBB for a color with channels 0...1
export function hex(c) {
  const h = (v) => Math.round(Math.min(Math.max(v, 0), 1) * 255).toString(16).padStart(2, '0').toUpperCase()
  return `#${h(c.r)}${h(c.g)}${h(c.b)}`
}

// same names and colors as ColorMath.palette in the ios app
const named = (name, r, g, b) => ({ name, rgb: { r: r / 255, g: g / 255, b: b / 255 } })
export const palette = [
  named('Red', 220, 30, 30),
  named('Orange', 255, 140, 0),
  named('Yellow', 255, 220, 0),
  named('Green', 40, 170, 60),
  named('Teal', 0, 128, 128),
  named('Cyan', 0, 200, 230),
  named('Blue', 30, 80, 220),
  named('Navy', 20, 30, 100),
  named('Purple', 130, 50, 170),
  named('Magenta', 220, 0, 200),
  named('Pink', 255, 140, 190),
  named('Brown', 130, 80, 40),
  named('Beige', 230, 215, 180),
  named('White', 255, 255, 255),
  named('Light Gray', 190, 190, 190),
  named('Gray', 128, 128, 128),
  named('Dark Gray', 70, 70, 70),
  named('Black', 0, 0, 0),
]

const neutrals = new Set(['White', 'Light Gray', 'Gray', 'Dark Gray', 'Black'])
// lab a/b length, how far from gray a color sits. same as ColorMath.grayCutoff
const GRAY_CUTOFF = 12

// nearest palette entry in lab space. a tinted color skips the grays, and brightness counts
// half, since the grays cover every brightness and used to win for dark or pale colors
export function closestNamed(c) {
  const lab = toLab(c)
  const tinted = Math.hypot(lab.a, lab.b) > GRAY_CUTOFF
  let best = palette[0], bestD = Infinity
  for (const entry of palette) {
    if (tinted && neutrals.has(entry.name)) continue
    const d = labDistance(lab, toLab(entry.rgb))
    if (d < bestD) { bestD = d; best = entry }
  }
  return best
}

export function toLab(c) {
  const linear = (v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
  const r = linear(c.r), g = linear(c.g), b = linear(c.b)
  // d65 white point
  const x = (0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047
  const y = 0.2126 * r + 0.7152 * g + 0.0722 * b
  const z = (0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883
  const f = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116)
  const fx = f(x), fy = f(y), fz = f(z)
  return { l: 116 * fy - 16, a: 500 * (fx - fy), b: 200 * (fy - fz) }
}

function labDistance(p, q) {
  return 0.5 * (p.l - q.l) ** 2 + (p.a - q.a) ** 2 + (p.b - q.b) ** 2
}

// harmonies: turn the hue around the color wheel, brightness and saturation stay put
export function complement(c) {
  return rotateHue(c, 180)
}

// the two colors a third of the way around the wheel either side
export function triad(c) {
  return [rotateHue(c, 120), rotateHue(c, 240)]
}

export function rotateHue(c, degrees) {
  const hsb = toHSB(c)
  hsb.h = (((hsb.h + degrees) % 360) + 360) % 360
  return toRGB(hsb)
}

export function toHSB(c) {
  const max = Math.max(c.r, c.g, c.b), min = Math.min(c.r, c.g, c.b), delta = max - min
  let h = 0
  if (delta > 0) {
    if (max === c.r) h = 60 * (((c.g - c.b) / delta) % 6)
    else if (max === c.g) h = 60 * ((c.b - c.r) / delta + 2)
    else h = 60 * ((c.r - c.g) / delta + 4)
  }
  if (h < 0) h += 360
  return { h, s: max === 0 ? 0 : delta / max, v: max }
}

export function toRGB({ h, s, v }) {
  const c = v * s, hp = h / 60, x = c * (1 - Math.abs((hp % 2) - 1)), m = v - c
  let r, g, b
  if (hp < 1) [r, g, b] = [c, x, 0]
  else if (hp < 2) [r, g, b] = [x, c, 0]
  else if (hp < 3) [r, g, b] = [0, c, x]
  else if (hp < 4) [r, g, b] = [0, x, c]
  else if (hp < 5) [r, g, b] = [x, 0, c]
  else [r, g, b] = [c, 0, x]
  return { r: r + m, g: g + m, b: b + m }
}
