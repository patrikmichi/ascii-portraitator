import type { Bitmap, Rect } from './bitmap'
import { clamp } from './color'

/** Source pixels and weights that each of `size` outputs averages over `length` from `start`. */
function spans(start: number, length: number, size: number, limit: number) {
  const step = length / size
  return Array.from({ length: size }, (_, i) => {
    const from = start + i * step
    const to = from + step
    const pixels: number[] = []
    const shares: number[] = []
    for (let p = Math.max(0, Math.floor(from)); p < Math.min(limit, to); p++) {
      const share = (Math.min(to, p + 1) - Math.max(from, p)) / step
      if (share <= 0) continue
      pixels.push(p)
      shares.push(share)
    }
    return { pixels, shares }
  })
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
  const horizontal = spans(rect.x, rect.width, width, source.width)
  const vertical = spans(rect.y, rect.height, height, source.height)
  // One source row averaged horizontally, as alpha-weighted color and alpha.
  const row = new Float64Array(width * 4)
  let rowOf = -1
  const sum = new Float64Array(width * 4)
  vertical.forEach(({ pixels, shares }, y) => {
    sum.fill(0)
    pixels.forEach((sourceY, n) => {
      if (sourceY !== rowOf) {
        row.fill(0)
        horizontal.forEach((span, x) => {
          for (let k = 0; k < span.pixels.length; k++) {
            const i = (sourceY * source.width + span.pixels[k]!) * 4
            const alpha = source.data[i + 3]! * span.shares[k]!
            row[x * 4] = row[x * 4]! + source.data[i]! * alpha
            row[x * 4 + 1] = row[x * 4 + 1]! + source.data[i + 1]! * alpha
            row[x * 4 + 2] = row[x * 4 + 2]! + source.data[i + 2]! * alpha
            row[x * 4 + 3] = row[x * 4 + 3]! + alpha
          }
        })
        rowOf = sourceY
      }
      for (let i = 0; i < sum.length; i++) sum[i] = sum[i]! + row[i]! * shares[n]!
    })
    for (let x = 0; x < width; x++) {
      const alpha = sum[x * 4 + 3]!
      if (alpha <= 0) continue
      const i = (y * width + x) * 4
      data[i] = sum[x * 4]! / alpha
      data[i + 1] = sum[x * 4 + 1]! / alpha
      data[i + 2] = sum[x * 4 + 2]! / alpha
      data[i + 3] = alpha
    }
  })
  return { width, height, data }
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
 * Three box blurs of radius 2, close to a Gaussian, applied to all four channels. Pixels with
 * transparency must be premultiplied.
 */
export function blur({ width, height, data }: Bitmap): Bitmap {
  let from = new Uint8ClampedArray(data)
  let to = new Uint8ClampedArray(data.length)
  for (let pass = 0; pass < 6; pass++) {
    const horizontal = pass % 2 === 0
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        for (let c = 0; c < 4; c++) {
          let sum = 0
          for (let d = -2; d <= 2; d++) {
            const sx = horizontal ? Math.max(0, Math.min(width - 1, x + d)) : x
            const sy = horizontal ? y : Math.max(0, Math.min(height - 1, y + d))
            sum += from[(sy * width + sx) * 4 + c]!
          }
          to[(y * width + x) * 4 + c] = sum / 5
        }
      }
    }
    ;[from, to] = [to, from]
  }
  return { width, height, data: from }
}
