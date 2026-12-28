import { resampleValues } from '../../engine'
import type { Mask } from '../../masking/types'

/** One drag of the brush, in the photo's pixels. */
export interface Stroke {
  erase: boolean
  radius: number
  /** x and y of each point, one after another. */
  points: readonly number[]
}

/** The share of the radius over which a stroke fades out. */
const rim = 0.25

function segment(mask: Mask, { erase, radius }: Stroke, ax: number, ay: number, bx: number, by: number) {
  const { width, height, data } = mask
  const dx = bx - ax
  const dy = by - ay
  const length = dx * dx + dy * dy
  for (let y = Math.max(0, Math.floor(Math.min(ay, by) - radius)); y < Math.min(height, Math.ceil(Math.max(ay, by) + radius)); y++) {
    for (let x = Math.max(0, Math.floor(Math.min(ax, bx) - radius)); x < Math.min(width, Math.ceil(Math.max(ax, bx) + radius)); x++) {
      const px = x + 0.5 - ax
      const py = y + 0.5 - ay
      const along = length ? Math.max(0, Math.min(1, (px * dx + py * dy) / length)) : 0
      const cover = Math.min(1, (radius - Math.hypot(px - along * dx, py - along * dy)) / (radius * rim))
      if (cover <= 0) continue
      const i = y * width + x
      const to = Math.round(255 * cover)
      // Going over the same place again changes nothing more.
      data[i] = erase ? Math.min(data[i]!, 255 - to) : Math.max(data[i]!, to)
    }
  }
}

/** A new mask with the strokes painted over `base`, which is left as it was. */
export function paint(base: Mask, strokes: readonly Stroke[]): Mask {
  const mask = { width: base.width, height: base.height, data: base.data.slice() }
  for (const stroke of strokes) {
    const { points } = stroke
    for (let i = 0; i < points.length; i += 2) {
      const from = Math.max(0, i - 2)
      segment(mask, stroke, points[from]!, points[from + 1]!, points[i]!, points[i + 1]!)
    }
  }
  return mask
}

/** A mask of the whole photo as subject, which is what is shown while no subject is known. */
export const full = ({ width, height }: { width: number; height: number }): Mask => ({
  width,
  height,
  data: new Uint8Array(width * height).fill(255),
})

/** Whether a mask marks too little of the photo to be a subject. */
export function isEmpty({ data }: Mask): boolean {
  // Stops at the first pixels that are enough, which a large mask with a subject soon has.
  const enough = data.length / 1000
  let marked = 0
  for (let i = 0; i < data.length && marked < enough; i++) if (data[i]! >= 105) marked++
  return marked < enough
}

/** The mask at another size, for the small copy of the photo. */
export const resizeMask = (mask: Mask, width: number, height: number): Mask => ({
  width,
  height,
  data: resampleValues(mask, width, height),
})

/** The mask as it stands: the one found or read, with what was brushed over it. */
export function editedMask(result: { mask: Mask; empty: boolean } | undefined, strokes: readonly Stroke[] | undefined): Mask | undefined {
  if (!result) return
  // Where no subject was found the whole photo is shown, and can be brushed from there.
  const base = result.empty ? full(result.mask) : result.mask
  if (strokes) return paint(base, strokes)
  return result.empty ? undefined : base
}
