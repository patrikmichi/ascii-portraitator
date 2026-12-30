/** Where a merge's second input shows, as one byte a pixel: 255 shows all of it, 0 none. */
import { gradientLine } from './backdrop'
import type { Bitmap } from './bitmap'
import type { MergeMask } from './merge'

export interface Matte {
  width: number
  height: number
  data: Uint8Array
}

/** How far a softness of 1 blurs a painted or cut edge, as a share of the longer side. */
const softest = 0.05

/** Three box blurs, which together come close to a Gaussian. Borders repeat their pixels. */
function blurred(values: Float32Array, width: number, height: number, radius: number): Float32Array {
  if (radius < 1) return values
  let from = values
  for (let turn = 0; turn < 6; turn++) {
    const across = turn % 2 === 0
    const [lines, length, step, next] = across ? [height, width, 1, width] : [width, height, width, 1]
    const into = new Float32Array(values.length)
    for (let line = 0; line < lines; line++) {
      const start = line * next
      const at = (i: number) => from[start + Math.max(0, Math.min(length - 1, i)) * step]!
      let sum = 0
      for (let i = -radius; i <= radius; i++) sum += at(i)
      for (let i = 0; i < length; i++) {
        into[start + i * step] = sum / (2 * radius + 1)
        sum += at(i + radius + 1) - at(i - radius)
      }
    }
    from = into
  }
  return from
}

/** The painted strokes, one over another. */
function painted(mask: MergeMask, width: number, height: number): Float32Array {
  const values = new Float32Array(width * height)
  for (const { erase, radius, points } of mask.strokes ?? []) {
    const reach = radius * Math.max(width, height)
    // One point alone is a dot, which is a line of no length.
    for (let i = 0; i < Math.max(2, points.length) - 2 || i === 0; i += 2) {
      const [ax, ay] = [points[i]! * width, points[i + 1]! * height]
      const [bx, by] = [(points[i + 2] ?? points[i]!) * width, (points[i + 3] ?? points[i + 1]!) * height]
      const [dx, dy] = [bx - ax, by - ay]
      const length = dx * dx + dy * dy
      const left = Math.max(0, Math.floor(Math.min(ax, bx) - reach - 1))
      const right = Math.min(width - 1, Math.ceil(Math.max(ax, bx) + reach + 1))
      const top = Math.max(0, Math.floor(Math.min(ay, by) - reach - 1))
      const bottom = Math.min(height - 1, Math.ceil(Math.max(ay, by) + reach + 1))
      for (let y = top; y <= bottom; y++) {
        for (let x = left; x <= right; x++) {
          const [px, py] = [x + 0.5 - ax, y + 0.5 - ay]
          const along = length ? Math.max(0, Math.min(1, (px * dx + py * dy) / length)) : 0
          const cover = reach + 0.5 - Math.hypot(px - along * dx, py - along * dy)
          if (cover <= 0) continue
          const at = y * width + x
          values[at] = erase ? Math.min(values[at]!, 1 - Math.min(1, cover)) : Math.max(values[at]!, Math.min(1, cover))
        }
      }
    }
  }
  return values
}

/** From 0 to 1 across the softness around the middle; without softness at once. */
const ramp = (value: number, softness: number): number =>
  Math.max(0, Math.min(1, softness ? (value - 0.5) / softness + 0.5 : value >= 0.5 ? 1 : 0))

function gradient({ angle = 90, shape = 'linear', softness }: MergeMask, width: number, height: number): Float32Array {
  const [x1, y1, x2, y2] = gradientLine({ from: '', to: '', angle, shape }, width, height)
  const [dx, dy] = [x2 - x1, y2 - y1]
  const length = dx * dx + dy * dy
  return Float32Array.from({ length: width * height }, (_, i) => {
    const [x, y] = [(i % width) + 0.5 - x1, Math.floor(i / width) + 0.5 - y1]
    return ramp(shape === 'radial' ? Math.hypot(x, y) / Math.sqrt(length) : (x * dx + y * dy) / length, softness)
  })
}

/**
 * The mask at the size of `subject` and `photo`, which are the same crop: the alpha of the one is
 * the person, and the colors of the other say what is light.
 */
export function matteOf(mask: MergeMask, subject: Bitmap, photo: Bitmap): Matte {
  const { width, height } = subject
  const { source, softness, invert } = mask
  const radius = Math.round(softness * softest * Math.max(width, height))
  let values: Float32Array
  if (source === 'person' || source === 'background') {
    values = blurred(Float32Array.from({ length: width * height }, (_, i) => subject.data[i * 4 + 3]! / 255), width, height, radius)
    if (source === 'background') values = values.map((value) => 1 - value)
  } else if (source === 'gradient') {
    values = gradient(mask, width, height)
  } else if (source === 'shape') {
    values = blurred(painted(mask, width, height), width, height, radius)
  } else {
    const { data } = photo
    values = Float32Array.from({ length: width * height }, (_, i) => {
      const light = ramp((0.2126 * data[i * 4]! + 0.7152 * data[i * 4 + 1]! + 0.0722 * data[i * 4 + 2]!) / 255, softness)
      return source === 'light' ? light : 1 - light
    })
  }
  const data = new Uint8Array(width * height)
  for (let i = 0; i < data.length; i++) data[i] = Math.round((invert ? 1 - values[i]! : values[i]!) * 255)
  return { width, height, data }
}
