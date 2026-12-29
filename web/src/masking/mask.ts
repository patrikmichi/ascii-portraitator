import { fitSize, resample, resampleValues, type Bitmap } from '../engine'
import type { CutMask, Mask } from './types'

/** Opacity from which a mask pixel counts as subject. */
const subject = 105

const luminance = (data: Uint8ClampedArray, i: number) =>
  (0.299 * data[i * 4]! + 0.587 * data[i * 4 + 1]! + 0.114 * data[i * 4 + 2]!) / 255

/** Whether the photo already carries a cutout in its alpha, which the engine draws without a mask. */
export function hasTransparency(image: Bitmap): boolean {
  for (let i = 3; i < image.data.length; i += 4) if (image.data[i]! < 235) return true
  return false
}

export type Size = Pick<Bitmap, 'width' | 'height'>

/** The longest edge of the small copy of a photo, which the looks are shown on. */
const smallEdge = 480

export const smallSize = (image: Size): Size => fitSize(image, Math.min(smallEdge, Math.max(image.width, image.height)))

/** Whether a mask marks too little of the photo to be a subject. */
export function isEmpty({ data }: Pick<Mask, 'data'>): boolean {
  // Stops at the first pixels that are enough, which a large mask with a subject soon has.
  const enough = data.length / 1000
  let marked = 0
  for (let i = 0; i < data.length && marked < enough; i++) if (data[i]! >= subject) marked++
  return marked < enough
}

/** The mask with its small copy and what else the editor asks of it, made where the mask is. */
export function handed(mask: Mask): CutMask {
  const { width, height } = smallSize(mask)
  return { ...mask, small: { width, height, data: resampleValues(mask, width, height) }, empty: isEmpty(mask) }
}

/** The buffers of a mask and of its copy, which move to the page rather than being copied. */
export const buffers = ({ data, small }: CutMask): Transferable[] => [data.buffer as ArrayBuffer, small.data.buffer as ArrayBuffer]

/** A supplied mask: white is subject, black is background, and transparent counts as black. */
export function importMask(image: Size, mask: Bitmap): Mask {
  if (mask.width !== image.width || mask.height !== image.height) {
    throw new Error('The mask must have the same dimensions as the photo.')
  }
  const data = new Uint8Array(mask.width * mask.height)
  for (let i = 0; i < data.length; i++) {
    data[i] = Math.round(luminance(mask.data, i) * mask.data[i * 4 + 3]!)
  }
  return { width: image.width, height: image.height, data }
}

export interface ScreenOptions {
  /** The screen color. Without one it is taken from the border of the photo. */
  color?: readonly [number, number, number]
  tolerance?: number
}

/** Removes a flat backdrop that reaches the edges of the photo, with a soft rim. */
export function screenMask(image: Bitmap, { color, tolerance = 55 }: ScreenOptions = {}): Mask {
  const { width, height, data } = image
  const edges = Array.from({ length: width }, (_, x) => x)
  for (let y = 1; y < height - 1; y++) edges.push(y * width, (y + 1) * width - 1)
  for (let x = 0; x < width; x++) edges.push((height - 1) * width + x)
  const stride = Math.max(1, Math.floor(edges.length / 420))
  const picks = edges.filter((_, i) => i % stride === 0)
  const target =
    color ??
    [0, 1, 2].map((channel) => {
      const values = picks.map((i) => data[i * 4 + channel]!).sort((a, b) => a - b)
      return values[values.length >> 1]!
    })
  const offset = (i: number, channel: number) => data[i * 4 + channel]! - target[channel]!
  const colorDistance = (i: number) => Math.hypot(offset(i, 0), offset(i, 1), offset(i, 2))
  if (picks.filter((i) => colorDistance(i) <= 0.62 * tolerance).length < 0.55 * picks.length) {
    throw new Error('This background is not a flat screen. Use a transparent cutout or a separate mask.')
  }
  // Lighting on a studio backdrop changes brightness more than hue.
  const distance = color
    ? colorDistance
    : (i: number) => {
        const r = offset(i, 0)
        const g = offset(i, 1)
        const b = offset(i, 2)
        const brightness = (r + g + b) / 3
        return Math.sqrt(Math.max(0, r * r + g * g + b * b - 2 * brightness * brightness))
      }
  const clear = (color ? 0.57 : 0.67) * tolerance
  const mask = new Uint8Array(width * height).fill(255)
  const visited = new Uint8Array(width * height)
  const queue = new Int32Array(width * height)
  let length = 0
  const add = (i: number) => {
    if (!visited[i] && distance(i) <= tolerance) {
      queue[length++] = i
      visited[i] = 1
    }
  }
  edges.forEach(add)
  for (let head = 0; head < length; head++) {
    const i = queue[head]!
    mask[i] = Math.round(255 * Math.max(0, Math.min(1, (distance(i) - clear) / (tolerance - clear))))
    if (i % width) add(i - 1)
    if (i % width !== width - 1) add(i + 1)
    if (i >= width) add(i - width)
    if (i + width < mask.length) add(i + width)
  }
  if (!mask.some((value, i) => (value * data[i * 4 + 3]!) / 255 >= subject)) {
    throw new Error('The screen color removed the whole image. Lower the tolerance or use a mask.')
  }
  return { width, height, data: mask }
}

/**
 * The input size of a matting network for a photo: the short side at `side`, or less so that the
 * long side stays within twice that, both in proportion and in the multiples of 32 it needs.
 */
export function matteSize(image: { width: number; height: number }, side: number): { width: number; height: number } {
  const scale = Math.min(side / Math.min(image.width, image.height), (2 * side) / Math.max(image.width, image.height))
  const fit = (length: number) => Math.max(32, Math.round((length * scale) / 32) * 32)
  return { width: fit(image.width), height: fit(image.height) }
}

/**
 * Keeps the largest connected subject. Around it stays a narrow soft fringe, or of a matte
 * every half-covered pixel that is nearer to it than to another subject.
 */
export function mainSubject({ width, height, data }: Mask, matte = false): Mask {
  const remaining = new Uint8Array(data.length)
  for (let i = 0; i < data.length; i++) remaining[i] = Number(data[i]! >= subject)
  const queue = new Int32Array(data.length)
  let best: Int32Array | undefined
  const take = (i: number, length: number) => {
    if (!remaining[i]) return length
    remaining[i] = 0
    queue[length] = i
    return length + 1
  }
  for (let seed = 0; seed < data.length; seed++) {
    let length = take(seed, 0)
    for (let head = 0; head < length; head++) {
      const i = queue[head]!
      if (i % width) length = take(i - 1, length)
      if (i % width !== width - 1) length = take(i + 1, length)
      if (i >= width) length = take(i - width, length)
      if (i + width < data.length) length = take(i + width, length)
    }
    if (length > (best?.length ?? 0)) best = queue.slice(0, length)
  }
  if (!best) return { width, height, data }
  const result = new Uint8Array(data.length)
  if (matte) {
    // Every subject spreads into the faint pixels around it at once, one step at a time.
    const owner = new Uint8Array(data.length)
    let length = 0
    const claim = (i: number, by: number) => {
      if (owner[i] || !data[i]) return
      owner[i] = by
      queue[length++] = i
    }
    for (const i of best) claim(i, 1)
    for (let i = 0; i < data.length; i++) if (data[i]! >= subject) claim(i, 2)
    for (let head = 0; head < length; head++) {
      const i = queue[head]!
      const by = owner[i]!
      if (by === 1) result[i] = data[i]!
      if (i % width) claim(i - 1, by)
      if (i % width !== width - 1) claim(i + 1, by)
      if (i >= width) claim(i - width, by)
      if (i + width < data.length) claim(i + width, by)
    }
    return { width, height, data: result }
  }
  for (const i of best) {
    result[i] = data[i]!
    const x = i % width
    const y = (i - x) / width
    for (let ny = Math.max(0, y - 2); ny <= Math.min(height - 1, y + 2); ny++) {
      for (let nx = Math.max(0, x - 2); nx <= Math.min(width - 1, x + 2); nx++) {
        // A solid pixel here that does not touch the subject belongs to another one.
        const near = ny * width + nx
        if (data[near]! < subject) result[near] = data[near]!
      }
    }
  }
  return { width, height, data: result }
}

/** The average over a square of `radius` around each value, cut off at the borders. */
function boxMean(values: Float32Array, width: number, height: number, radius: number): Float32Array {
  const stride = width + 1
  const sums = new Float64Array(stride * (height + 1))
  for (let y = 0; y < height; y++) {
    let row = 0
    for (let x = 0; x < width; x++) {
      row += values[y * width + x]!
      sums[(y + 1) * stride + x + 1] = sums[y * stride + x + 1]! + row
    }
  }
  const result = new Float32Array(width * height)
  for (let y = 0; y < height; y++) {
    const top = Math.max(0, y - radius)
    const bottom = Math.min(height, y + radius + 1)
    for (let x = 0; x < width; x++) {
      const left = Math.max(0, x - radius)
      const right = Math.min(width, x + radius + 1)
      const total =
        sums[bottom * stride + right]! - sums[top * stride + right]! - sums[bottom * stride + left]! + sums[top * stride + left]!
      result[y * width + x] = total / ((bottom - top) * (right - left))
    }
  }
  return result
}

/**
 * Scales a coarse mask to the photo, moving its edges onto the edges of the photo with a
 * guided filter. The filter is fitted at the mask's size and applied to every photo pixel.
 * A matte already follows the photo, so the filter may only take away from it, which opens
 * the gaps between strands without spreading a glow around them.
 */
export function refine(coarse: Mask, image: Bitmap, matte = false): Mask {
  const width = Math.min(coarse.width, image.width)
  const height = Math.min(coarse.height, image.height)
  const guide = resample(image, width, height).data
  const rgba = new Uint8ClampedArray(coarse.data.length * 4).fill(255)
  for (let i = 0; i < coarse.data.length; i++) rgba[i * 4] = coarse.data[i]!
  const target = resample({ width: coarse.width, height: coarse.height, data: rgba }, width, height).data

  const size = width * height
  // Single precision halves the memory, and only the running sums of the averages need double.
  const I = new Float32Array(size)
  const p = new Float32Array(size)
  const II = new Float32Array(size)
  const Ip = new Float32Array(size)
  for (let i = 0; i < size; i++) {
    I[i] = luminance(guide, i)
    p[i] = target[i * 4]! / 255
    II[i] = I[i]! * I[i]!
    Ip[i] = I[i]! * p[i]!
  }
  const radius = Math.max(4, Math.round(Math.max(width, height) / 128))
  const mean = (values: Float32Array) => boxMean(values, width, height, radius)
  const [meanI, meanP, meanII, meanIp] = [mean(I), mean(p), mean(II), mean(Ip)]
  const a = new Float32Array(size)
  const b = new Float32Array(size)
  for (let i = 0; i < size; i++) {
    a[i] = (meanIp[i]! - meanI[i]! * meanP[i]!) / (meanII[i]! - meanI[i]! * meanI[i]! + 1e-3)
    b[i] = meanP[i]! - a[i]! * meanI[i]!
  }
  const slope = mean(a)
  const shift = mean(b)

  const data = new Uint8Array(image.width * image.height)
  for (let y = 0; y < image.height; y++) {
    const v = Math.max(0, Math.min(height - 1, ((y + 0.5) * height) / image.height - 0.5))
    const top = Math.floor(v)
    const below = Math.min(height - 1, top + 1)
    const fy = v - top
    for (let x = 0; x < image.width; x++) {
      const u = Math.max(0, Math.min(width - 1, ((x + 0.5) * width) / image.width - 0.5))
      const left = Math.floor(u)
      const right = Math.min(width - 1, left + 1)
      const fx = u - left
      const at = (values: Float32Array) =>
        (values[top * width + left]! * (1 - fx) + values[top * width + right]! * fx) * (1 - fy) +
        (values[below * width + left]! * (1 - fx) + values[below * width + right]! * fx) * fy
      const i = y * image.width + x
      const fitted = Math.max(0, Math.min(1, at(slope) * luminance(image.data, i) + at(shift)))
      data[i] = Math.round(255 * (matte ? Math.min(fitted, at(p)) : fitted))
    }
  }
  return { width: image.width, height: image.height, data }
}

/** What every model's raw mask goes through before it is used on the photo. */
export const finishMask = (coarse: Mask, image: Bitmap, matte = false): Mask =>
  refine(mainSubject(coarse, matte), image, matte)
