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
  const outer = radius * radius
  const inner = (radius * (1 - rim)) ** 2
  for (let y = Math.max(0, Math.floor(Math.min(ay, by) - radius)); y < Math.min(height, Math.ceil(Math.max(ay, by) + radius)); y++) {
    for (let x = Math.max(0, Math.floor(Math.min(ax, bx) - radius)); x < Math.min(width, Math.ceil(Math.max(ax, bx) + radius)); x++) {
      const px = x + 0.5 - ax
      const py = y + 0.5 - ay
      const along = length ? Math.max(0, Math.min(1, (px * dx + py * dy) / length)) : 0
      const offX = px - along * dx
      const offY = py - along * dy
      const off = offX * offX + offY * offY
      // Most of the box lies beside the stroke, or well within it, where no root is needed.
      if (off >= outer) continue
      const cover = off <= inner ? 1 : (radius - Math.sqrt(off)) / (radius * rim)
      const i = y * width + x
      const to = Math.round(255 * cover)
      // Going over the same place again changes nothing more.
      data[i] = erase ? Math.min(data[i]!, 255 - to) : Math.max(data[i]!, to)
    }
  }
}

const same = (one: Stroke, other: Stroke | undefined) =>
  one.erase === other?.erase &&
  one.radius === other.radius &&
  one.points.length === other.points.length &&
  one.points.every((value, i) => value === other.points[i])

/**
 * Paints strokes over `base`, which is left as it was, and gives a new mask each time. Strokes that
 * only add to those of the time before cost what they add.
 */
export function brushing(base: Mask): (strokes: readonly Stroke[]) => Mask {
  const mask = { width: base.width, height: base.height, data: base.data.slice() }
  let done: readonly Stroke[] = []
  return (strokes) => {
    if (!done.every((stroke, i) => same(stroke, strokes[i]))) {
      mask.data.set(base.data)
      done = []
    }
    for (const stroke of strokes.slice(done.length)) {
      const { points } = stroke
      for (let i = 0; i < points.length; i += 2) {
        const from = Math.max(0, i - 2)
        segment(mask, stroke, points[from]!, points[from + 1]!, points[i]!, points[i + 1]!)
      }
    }
    done = strokes
    return { ...mask, data: mask.data.slice() }
  }
}

/** A mask of the whole photo as subject, which is what is shown while no subject is known. */
export const full = ({ width, height }: { width: number; height: number }): Mask => ({
  width,
  height,
  data: new Uint8Array(width * height).fill(255),
})

/** The mask as it was found or read. Where no subject was found the whole photo is shown. */
export const foundMask = (result: { mask: Mask; empty: boolean } | undefined): Mask | undefined =>
  result && !result.empty ? result.mask : undefined
