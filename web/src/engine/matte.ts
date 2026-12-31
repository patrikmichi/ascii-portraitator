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

/**
 * Longest edge a painted shape is drawn at, whatever the size of the picture. The matte is read
 * with linear filtering, which stretches it over the frame.
 */
export const paintedLongest = 1024

/** How far left and right a line reaches into the row at `y`, within `reach` of it. */
function across(ax: number, ay: number, bx: number, by: number, reach: number, y: number, span: [number, number]): boolean {
  let [left, right] = [Infinity, -Infinity]
  const length = Math.hypot(bx - ax, by - ay)
  for (const [x, cy] of [[ax, ay], [bx, by]] as const) {
    const half = reach * reach - (y - cy) * (y - cy)
    if (half < 0) continue
    left = Math.min(left, x - Math.sqrt(half))
    right = Math.max(right, x + Math.sqrt(half))
  }
  // The straight sides, which run beside the line between the two round ends.
  if (length && by !== ay) {
    const [ox, oy] = [(-(by - ay) / length) * reach, ((bx - ax) / length) * reach]
    for (const side of [-1, 1]) {
      const along = (y - ay - side * oy) / (by - ay)
      if (along < 0 || along > 1) continue
      const x = ax + side * ox + along * (bx - ax)
      left = Math.min(left, x)
      right = Math.max(right, x)
    }
  }
  span[0] = left
  span[1] = right
  return left <= right
}

/**
 * The painted strokes, one over another. They are taken from the last to the first, so that a pixel
 * that a later stroke covers whole is not looked at again: what a brush covers then costs no more
 * than a row of its edges, however wide it is. `tally` counts the rows and pixels looked at.
 */
export function painted(mask: MergeMask, width: number, height: number, tally?: { work: number }): Float32Array {
  const size = width * height
  // What the later strokes make of a pixel holds it between these two; they meet once it is settled.
  const low = new Float32Array(size)
  const high = new Float32Array(size).fill(1)
  /** The first pixel from each on that is not settled, a row ending after its last. */
  const stride = width + 1
  const next = new Int32Array(stride * height)
  for (let i = 0; i < next.length; i++) next[i] = i
  const open = (i: number) => {
    while (next[i] !== i) {
      next[i] = next[next[i]!]!
      i = next[i]!
    }
    return i
  }
  let left = size
  let work = 0
  const span: [number, number] = [0, 0]
  const strokes = mask.strokes ?? []
  for (let s = strokes.length - 1; s >= 0 && left > 0; s--) {
    const { erase, radius, points } = strokes[s]!
    const reach = radius * Math.max(width, height)
    // One point alone is a dot, which is a line of no length.
    for (let i = 0; i < Math.max(2, points.length) - 2 || i === 0; i += 2) {
      const [ax, ay] = [points[i]! * width, points[i + 1]! * height]
      const [bx, by] = [(points[i + 2] ?? points[i]!) * width, (points[i + 3] ?? points[i + 1]!) * height]
      const [dx, dy] = [bx - ax, by - ay]
      const length = dx * dx + dy * dy
      const top = Math.max(0, Math.ceil(Math.min(ay, by) - reach - 1))
      const bottom = Math.min(height - 1, Math.floor(Math.max(ay, by) + reach))
      for (let y = top; y <= bottom; y++) {
        work++
        const row = y * stride
        if (open(row) === row + width || !across(ax, ay, bx, by, reach + 0.5, y + 0.5, span)) continue
        const from = Math.max(0, Math.ceil(span[0] - 0.5))
        const to = Math.min(width - 1, Math.floor(span[1] - 0.5))
        if (from > to) continue
        // The part covered whole, which is settled without measuring.
        let [first, last] = [to + 1, to]
        if (reach > 0.5 && across(ax, ay, bx, by, reach - 0.5, y + 0.5, span)) {
          first = Math.max(from, Math.ceil(span[0] - 0.5))
          last = Math.min(to, Math.floor(span[1] - 0.5))
          if (first > last) [first, last] = [to + 1, to]
        }
        for (let at = open(row + from); at <= row + to; at = open(at + 1)) {
          const x = at - row
          let cover = 1
          if (x < first || x > last) {
            const [px, py] = [x + 0.5 - ax, y + 0.5 - ay]
            const along = length ? Math.max(0, Math.min(1, (px * dx + py * dy) / length)) : 0
            cover = Math.min(1, reach + 0.5 - Math.hypot(px - along * dx, py - along * dy))
          }
          work++
          if (cover <= 0) continue
          const pixel = y * width + x
          if (erase) high[pixel] = Math.min(high[pixel]!, Math.max(1 - cover, low[pixel]!))
          else low[pixel] = Math.max(low[pixel]!, Math.min(cover, high[pixel]!))
          if (low[pixel]! >= high[pixel]!) {
            next[at] = at + 1
            left--
          }
        }
      }
    }
  }
  if (tally) tally.work += work
  return low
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
 * The mask of the crop that `subject` and `photo` show at one size: the alpha of the one is the
 * person, and the colors of the other say what is light. It has their size, except that a painted
 * shape stays within `paintedLongest`.
 */
export function matteOf(mask: MergeMask, subject: Bitmap, photo: Bitmap): Matte {
  const { source, softness, invert } = mask
  const scale = source === 'shape' ? Math.min(1, paintedLongest / Math.max(subject.width, subject.height)) : 1
  const width = Math.max(1, Math.round(subject.width * scale))
  const height = Math.max(1, Math.round(subject.height * scale))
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
