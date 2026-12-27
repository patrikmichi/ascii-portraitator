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
