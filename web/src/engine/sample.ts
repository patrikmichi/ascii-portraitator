import type { Bitmap, Rect } from './bitmap'
import { clamp } from './color'
import type { Store } from './store'

/**
 * Source pixels and weights that each of `size` outputs averages over `length` from `start`.
 * Output `i` takes `shares[first[i]]` up to `shares[first[i + 1]]`, of the pixels at the same
 * places in `pixels`.
 */
function spans(start: number, length: number, size: number, limit: number) {
  const step = length / size
  const first = new Int32Array(size + 1)
  const pixels: number[] = []
  const shares: number[] = []
  for (let i = 0; i < size; i++) {
    const from = start + i * step
    const to = from + step
    for (let p = Math.max(0, Math.floor(from)); p < Math.min(limit, to); p++) {
      const share = (Math.min(to, p + 1) - Math.max(from, p)) / step
      if (share <= 0) continue
      pixels.push(p)
      shares.push(share)
    }
    first[i + 1] = pixels.length
  }
  return { first, pixels: Int32Array.from(pixels), shares: Float64Array.from(shares) }
}

/**
 * Area average of `rect` of the source at `width` × `height`. Colors are weighted by alpha,
 * and the parts of the rectangle outside the source are transparent.
 */
export function resample(
  source: Bitmap,
  width: number,
  height: number,
  rect: Rect = { x: 0, y: 0, width: source.width, height: source.height },
): Bitmap {
  const data = new Uint8ClampedArray(width * height * 4)
  const from = source.data
  const across = spans(rect.x, rect.width, width, source.width)
  const down = spans(rect.y, rect.height, height, source.height)
  // One source row averaged horizontally, as alpha-weighted color and alpha.
  const row = new Float64Array(width * 4)
  let rowOf = -1
  const sum = new Float64Array(width * 4)
  for (let y = 0; y < height; y++) {
    sum.fill(0)
    for (let n = down.first[y]!; n < down.first[y + 1]!; n++) {
      const sourceY = down.pixels[n]!
      if (sourceY !== rowOf) {
        const base = sourceY * source.width
        for (let x = 0; x < width; x++) {
          let r = 0
          let g = 0
          let b = 0
          let a = 0
          for (let k = across.first[x]!, end = across.first[x + 1]!; k < end; k++) {
            const i = (base + across.pixels[k]!) * 4
            const alpha = from[i + 3]! * across.shares[k]!
            r += from[i]! * alpha
            g += from[i + 1]! * alpha
            b += from[i + 2]! * alpha
            a += alpha
          }
          row[x * 4] = r
          row[x * 4 + 1] = g
          row[x * 4 + 2] = b
          row[x * 4 + 3] = a
        }
        rowOf = sourceY
      }
      const share = down.shares[n]!
      for (let i = 0; i < sum.length; i++) sum[i] = sum[i]! + row[i]! * share
    }
    for (let x = 0; x < width; x++) {
      const alpha = sum[x * 4 + 3]!
      if (alpha <= 0) continue
      const i = (y * width + x) * 4
      data[i] = sum[x * 4]! / alpha
      data[i + 1] = sum[x * 4 + 1]! / alpha
      data[i + 2] = sum[x * 4 + 2]! / alpha
      data[i + 3] = alpha
    }
  }
  return { width, height, data }
}

/**
 * A part of the bitmap made larger to `width` by `height` pixels, each one blended from the four
 * around its place, color counting by its alpha.
 */
export function enlarged(source: Bitmap, width: number, height: number, part: Rect): ImageData {
  const out = new ImageData(part.width, part.height)
  const from = source.data
  const places = (start: number, length: number, size: number, of: number) =>
    Array.from({ length }, (_, i) => {
      const at = Math.max(0, Math.min(of - 1, ((start + i + 0.5) * of) / size - 0.5))
      const low = Math.floor(at)
      return [low, Math.min(of - 1, low + 1), at - low] as const
    })
  const across = places(part.x, part.width, width, source.width)
  const down = places(part.y, part.height, height, source.height)
  let o = 0
  for (const [top, bottom, fy] of down) {
    for (const [left, right, fx] of across) {
      const a = (top * source.width + left) * 4
      const b = (top * source.width + right) * 4
      const c = (bottom * source.width + left) * 4
      const d = (bottom * source.width + right) * 4
      const wa = (1 - fx) * (1 - fy) * from[a + 3]!
      const wb = fx * (1 - fy) * from[b + 3]!
      const wc = (1 - fx) * fy * from[c + 3]!
      const wd = fx * fy * from[d + 3]!
      const alpha = wa + wb + wc + wd
      if (alpha) {
        for (let channel = 0; channel < 3; channel++) {
          out.data[o + channel] =
            (from[a + channel]! * wa + from[b + channel]! * wb + from[c + channel]! * wc + from[d + channel]! * wd) / alpha
        }
      }
      out.data[o + 3] = alpha
      o += 4
    }
  }
  return out
}

/**
 * The area average of one value per pixel, such as a mask, at `width` × `height`. Spreading it
 * over four channels for `resample` would hold up the page for a large photo.
 */
export function resampleValues(
  source: { width: number; height: number; data: Uint8Array },
  width: number,
  height: number,
  rect: Rect = { x: 0, y: 0, width: source.width, height: source.height },
): Uint8Array<ArrayBuffer> {
  const across = spans(rect.x, rect.width, width, source.width)
  const down = spans(rect.y, rect.height, height, source.height)
  const result = new Uint8ClampedArray(width * height)
  const row = new Float64Array(width)
  let rowOf = -1
  const sum = new Float64Array(width)
  for (let y = 0; y < height; y++) {
    sum.fill(0)
    for (let n = down.first[y]!; n < down.first[y + 1]!; n++) {
      const sourceY = down.pixels[n]!
      if (sourceY !== rowOf) {
        const base = sourceY * source.width
        for (let x = 0; x < width; x++) {
          let value = 0
          for (let k = across.first[x]!, end = across.first[x + 1]!; k < end; k++) value += source.data[base + across.pixels[k]!]! * across.shares[k]!
          row[x] = value
        }
        rowOf = sourceY
      }
      const share = down.shares[n]!
      for (let x = 0; x < width; x++) sum[x] = sum[x]! + row[x]! * share
    }
    result.set(sum, y * width)
  }
  return new Uint8Array(result.buffer)
}

/**
 * `resample` of the whole bitmap, with `antialias` on request, kept in the store: the bitmap's
 * pixels must not change. The result is shared and must not change either.
 */
export function averaged(store: Store, source: Bitmap, width: number, height: number, smooth = false): Bitmap {
  const name = `samples ${width}×${height}${smooth ? ' smooth' : ''}`
  let copy = store.get<Bitmap>(source, name)
  if (!copy) {
    copy = resample(source, width, height)
    if (smooth) antialias(source, copy)
    store.set(source, name, copy, copy.data.byteLength)
  }
  return copy
}

const taps = [1, 4, 18, 18, 4, 1]

/**
 * Blends each sample's color with its neighbors to keep fine textures from shimmering at cell
 * scale. Coverage is kept, so the silhouette does not widen.
 */
export function antialias(frame: Bitmap, samples: Bitmap): void {
  const { width: columns, height: rows, data } = samples
  const amount = clamp(Math.min(frame.width / columns, frame.height / rows) - 1)
  if (!amount) return
  const width = columns * 2
  const height = rows * 2
  const fine = resample(frame, width, height).data
  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < columns; column++) {
      const i = (row * columns + column) * 4
      if (data[i + 3]! < 16) continue
      let r = 0
      let g = 0
      let b = 0
      let opacity = 0
      for (let dy = 0; dy < taps.length; dy++) {
        const y = Math.max(0, Math.min(height - 1, row * 2 + dy - 2))
        for (let dx = 0; dx < taps.length; dx++) {
          const x = Math.max(0, Math.min(width - 1, column * 2 + dx - 2))
          const offset = (y * width + x) * 4
          const weight = taps[dy]! * taps[dx]! * fine[offset + 3]!
          opacity += weight
          r += fine[offset]! * weight
          g += fine[offset + 1]! * weight
          b += fine[offset + 2]! * weight
        }
      }
      if (!opacity) continue
      data[i] = data[i]! + (r / opacity - data[i]!) * amount
      data[i + 1] = data[i + 1]! + (g / opacity - data[i + 1]!) * amount
      data[i + 2] = data[i + 2]! + (b / opacity - data[i + 2]!) * amount
    }
  }
}

/**
 * A copy with colors multiplied by alpha, the form in which pixels can be filtered without
 * the colors of transparent ones showing.
 */
export function premultiply({ width, height, data }: Bitmap): Bitmap {
  const result = new Uint8ClampedArray(data)
  for (let i = 0; i < result.length; i += 4) {
    const alpha = result[i + 3]! / 255
    result[i] = result[i]! * alpha
    result[i + 1] = result[i + 1]! * alpha
    result[i + 2] = result[i + 2]! * alpha
  }
  return { width, height, data: result }
}

/**
 * Three box blurs of `radius`, close to a Gaussian, applied to all four channels. A radius between
 * whole numbers takes that share of the next pixel on each side. Pixels with transparency must be
 * premultiplied.
 */
export function blur({ width, height, data }: Bitmap, radius = 2): Bitmap {
  const whole = Math.floor(radius)
  const part = radius - whole
  let from = new Uint8ClampedArray(data)
  let to = new Uint8ClampedArray(data.length)
  for (let pass = 0; pass < 6; pass++) {
    const horizontal = pass % 2 === 0
    const [lines, length] = horizontal ? [height, width] : [width, height]
    const [step, next] = horizontal ? [4, width * 4] : [width * 4, 4]
    for (let line = 0; line < lines; line++) {
      for (let c = 0; c < 4; c++) {
        const start = line * next + c
        const at = (i: number) => from[start + Math.max(0, Math.min(length - 1, i)) * step]!
        let sum = 0
        for (let i = -whole; i <= whole; i++) sum += at(i)
        for (let i = 0; i < length; i++) {
          to[start + i * step] = (sum + part * (at(i - whole - 1) + at(i + whole + 1))) / (2 * radius + 1)
          sum += at(i + whole + 1) - at(i - whole)
        }
      }
    }
    ;[from, to] = [to, from]
  }
  return { width, height, data: from }
}

/** Below this alpha a style puts no mark on a sample. */
const faint = 16

/**
 * Gives every sample too faint for a mark the color and alpha of its most covered neighbor within
 * `reach` samples, so that a style's marks reach past the subject's edge. Where a layer is cut
 * along the mask afterwards, this leaves none of the edge bare. The style still lays its marks
 * by its own pattern, and the samples further in stay as they are.
 */
export function spread({ width, height, data }: Bitmap, reach: number): Bitmap {
  const out = new Uint8ClampedArray(data)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const at = (y * width + x) * 4
      if (data[at + 3]! >= faint) continue
      let from = -1
      for (let ny = Math.max(0, y - reach); ny <= Math.min(height - 1, y + reach); ny++) {
        for (let nx = Math.max(0, x - reach); nx <= Math.min(width - 1, x + reach); nx++) {
          const near = (ny * width + nx) * 4
          if (data[near + 3]! >= faint && (from < 0 || data[near + 3]! > data[from + 3]!)) from = near
        }
      }
      if (from >= 0) out.set(data.subarray(from, from + 4), at)
    }
  }
  return { width, height, data: out }
}
