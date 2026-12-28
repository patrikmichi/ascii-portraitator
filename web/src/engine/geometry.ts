import type { Bitmap, Rect } from './bitmap'

export const maxSize = 8192

export type Aspect = number | 'original' | '1:1' | '4:5' | '3:2' | '16:9' | '9:16'

const ratios = { '1:1': 1, '4:5': 4 / 5, '3:2': 3 / 2, '16:9': 16 / 9, '9:16': 9 / 16 }

/** The square around everything visible, with `padding` as a share of its side. */
export function fitCrop({ data, width, height }: Bitmap, padding = 0.045): { x: number; y: number; size: number } {
  let left = width
  let top = height
  let right = 0
  let bottom = 0
  for (let i = 0; i < width * height; i++) {
    if (data[i * 4 + 3]! < 24) continue
    const x = i % width
    const y = Math.floor(i / width)
    left = Math.min(left, x)
    top = Math.min(top, y)
    right = Math.max(right, x + 1)
    bottom = Math.max(bottom, y + 1)
  }
  if (right <= left || bottom <= top) throw new Error('Foreground mask is empty.')
  const span = Math.max(right - left, bottom - top)
  const size = span + 2 * Math.round((span * padding) / (1 - 2 * padding))
  return { x: (left + right - size) / 2, y: (top + bottom - size) / 2, size }
}

/**
 * The crop of a cutout at an aspect ratio. By default it grows around the subject; with
 * `keep` the photo has no cutout, and the crop stays inside it.
 */
export function framing(cutout: Bitmap, aspect: Aspect, keep = false, padding?: number): Rect {
  const { width, height } = cutout
  const ratio = typeof aspect === 'number' ? aspect : aspect === 'original' ? width / height : ratios[aspect]
  if (keep) {
    const w = Math.min(width, height * ratio)
    const h = Math.min(height, width / ratio)
    return { x: (width - w) / 2, y: (height - h) / 2, width: w, height: h }
  }
  const square = fitCrop(cutout, padding)
  const w = square.size * Math.max(1, ratio)
  const h = square.size * Math.max(1, 1 / ratio)
  return { x: square.x + (square.size - w) / 2, y: square.y + (square.size - h) / 2, width: w, height: h }
}

/**
 * The crop around everything visible at a ratio, which `padding` widens by that share of each
 * side. The bounds are fitted to the ratio themselves, so a long subject stays close to its size.
 * Where an edge of the photo cuts through the subject, the crop stays against it and never
 * reaches past, so that nothing is drawn along the cut. Where two opposite edges do, the crop
 * is no longer than the photo between them.
 */
export function subjectCrop({ data, width, height }: Bitmap, aspect: Aspect, padding = 0.045): Rect {
  let [left, top, right, bottom] = [width, height, 0, 0]
  let hidden = false
  for (let i = 0; i < width * height; i++) {
    if (data[i * 4 + 3]! < 24) {
      hidden = true
      continue
    }
    const x = i % width
    const y = Math.floor(i / width)
    left = Math.min(left, x)
    top = Math.min(top, y)
    right = Math.max(right, x + 1)
    bottom = Math.max(bottom, y + 1)
  }
  return cropAround({ left, top, right, bottom, hidden }, { width, height }, aspect, padding)
}

/** What of a photo can be seen: the box around it, and whether anything is hidden. */
export interface Seen {
  left: number
  top: number
  right: number
  bottom: number
  hidden: boolean
}

/** `subjectCrop` of a photo of this size of which this is seen. */
export function cropAround(
  { left, top, right, bottom, hidden }: Seen,
  { width, height }: { width: number; height: number },
  aspect: Aspect,
  padding = 0.045,
): Rect {
  if (right <= left || bottom <= top) throw new Error('Foreground mask is empty.')
  const [across, down] = String(aspect).split(':').map(Number)
  const ratio = aspect === 'original' ? width / height : typeof aspect === 'number' ? aspect : across! / down!
  const inner = Math.max(right - left, (bottom - top) * ratio)
  let w = inner + 2 * Math.round((inner * padding) / (1 - 2 * padding))
  let h = w / ratio
  // A photo with nothing hidden is no cutout, and its edges cut through nobody.
  const cut = { left: hidden && left === 0, top: hidden && top === 0, right: hidden && right === width, bottom: hidden && bottom === height }
  if (cut.left && cut.right && w > width) [w, h] = [width, width / ratio]
  if (cut.top && cut.bottom && h > height) [w, h] = [height * ratio, height]
  let x = (left + right - w) / 2
  let y = (top + bottom - h) / 2
  if (cut.left) x = Math.max(x, 0)
  if (cut.right) x = Math.min(x, width - w)
  if (cut.top) y = Math.max(y, 0)
  if (cut.bottom) y = Math.min(y, height - h)
  return { x, y, width: w, height: h }
}

export function checkCrop(crop: Rect, photo: { width: number; height: number }): void {
  if (
    ![crop.x, crop.y, crop.width, crop.height].every(Number.isFinite) ||
    Math.min(crop.width, crop.height) < 1 ||
    Math.max(crop.width, crop.height) > 4 * Math.max(photo.width, photo.height)
  ) {
    throw new Error('The crop is out of range.')
  }
}

/** Width and height of an image of the crop whose longest edge is `longest` pixels. */
export function fitSize(crop: { width: number; height: number }, longest: number): { width: number; height: number } {
  const scale = longest / Math.max(crop.width, crop.height)
  return {
    width: Math.max(1, Math.round(crop.width * scale)),
    height: Math.max(1, Math.round(crop.height * scale)),
  }
}

export interface Point {
  x: number
  y: number
}

/**
 * How a photo is set upright before it is cropped: quarter turns clockwise, then mirrored left to
 * right or top to bottom, then straightened by -45 to 45 degrees, clockwise.
 */
export interface Turn {
  rotate?: 0 | 90 | 180 | 270
  flipX?: boolean
  flipY?: boolean
  straighten?: number
}

/** The picture a turn gives, which crops, Fit to subject and the crop limits work in. */
export interface Orientation {
  width: number
  height: number
  /** Pixels of the turned picture to one of the photo: straightening enlarges. */
  scale: number
  toTurned(point: Point): Point
  toPhoto(point: Point): Point
}

/** The turn that shows what `turn` shows, rotated clockwise by `by` more. */
export function turnedBy({ rotate = 0, flipX = false, flipY = false, straighten }: Turn, by: 90 | 180 | 270): Turn {
  // A quarter turn after a mirror is the mirror across the other axis after the quarter turn.
  const swapped = by !== 180
  return {
    rotate: ((rotate + by) % 360) as Turn['rotate'],
    flipX: swapped ? flipY : flipX,
    flipY: swapped ? flipX : flipY,
    straighten,
  }
}

/**
 * Where a photo's points go when it is turned. A straightened picture is enlarged about its
 * middle just enough to have no empty corner, so it keeps its size and every crop inside it is
 * inside the photo.
 */
export function orientation(photo: { width: number; height: number }, turn: Turn = {}): Orientation {
  const { rotate = 0, flipX = false, flipY = false, straighten = 0 } = turn
  if (![0, 90, 180, 270].includes(rotate)) throw new Error('turn.rotate: must be 0, 90, 180 or 270.')
  if (!(Math.abs(straighten) <= 45)) throw new Error('turn.straighten: must be a number from -45 to 45.')
  const quarter = rotate === 90 || rotate === 270
  const width = quarter ? photo.height : photo.width
  const height = quarter ? photo.width : photo.height
  const radians = (rotate * Math.PI) / 180
  const cos = Math.round(Math.cos(radians))
  const sin = Math.round(Math.sin(radians))
  const angle = (straighten * Math.PI) / 180
  const c = Math.cos(angle)
  const s = Math.sin(angle)
  const scale = c + Math.abs(s) * Math.max(width / height, height / width)
  const across = flipX ? -1 : 1
  const down = flipY ? -1 : 1
  return {
    width,
    height,
    scale,
    // Both work from the middle of the picture they start from.
    toTurned({ x, y }) {
      const dx = x - photo.width / 2
      const dy = y - photo.height / 2
      const u = across * (dx * cos - dy * sin)
      const v = down * (dx * sin + dy * cos)
      return { x: width / 2 + scale * (u * c - v * s), y: height / 2 + scale * (u * s + v * c) }
    },
    toPhoto({ x, y }) {
      const dx = (x - width / 2) / scale
      const dy = (y - height / 2) / scale
      const u = across * (dx * c + dy * s)
      const v = down * (dy * c - dx * s)
      return { x: photo.width / 2 + u * cos + v * sin, y: photo.height / 2 + v * cos - u * sin }
    },
  }
}
