import type { Bitmap } from './bitmap'
import { clamp, luma, lumaOf, type Painter, type Rgb } from './color'
import { nth } from './select'

const bayer = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5]

/** The range of brightness in the visible samples that is stretched to the full tone range. */
export function toneRange({ data }: Bitmap): { lower: number; upper: number } {
  const all = new Float64Array(data.length / 4)
  let count = 0
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3]! >= 180) all[count++] = lumaOf(data[i]!, data[i + 1]!, data[i + 2]!)
  }
  if (!count) throw new Error('The rendered grid has no visible subject.')
  const levels = all.subarray(0, count)
  const lower = Math.min(0.3, nth(levels, Math.floor((count - 1) * 0.028)))
  const upper = Math.max(lower + 0.23, 0.5, nth(levels, Math.floor((count - 1) * 0.965)))
  return { lower, upper }
}

export interface Tone {
  /** Position of the sample, also its index in a grid of the samples' size. */
  cell: number
  column: number
  row: number
  color: Rgb
  /** The sample's alpha, 0 to 255. */
  alpha: number
  coverage: number
  /** How much mark the cell gets, 0 to 1. */
  strength: number
  /** Ordered-dither threshold of the cell. */
  noise: number
}

/** Calls `visit` for every sample that the subject covers, with its tone. */
export function eachTone(samples: Bitmap, painter: Painter, visit: (tone: Tone) => void, invert = false): void {
  const { lower, upper } = toneRange(samples)
  const { width, height, data } = samples
  for (let cell = 0; cell < width * height; cell++) {
    const i = cell * 4
    const alpha = data[i + 3]!
    if (alpha < 16) continue
    const column = cell % width
    const row = Math.floor(cell / width)
    const color: Rgb = [data[i]!, data[i + 1]!, data[i + 2]!]
    const coverage = (alpha / 255) ** 0.75
    const value = clamp((luma(color) - lower) / (upper - lower))
    const noise = (bayer[(row % 4) * 4 + (column % 4)]! + 0.5) / 16
    const light = painter.lightInk !== invert ? value : 1 - value
    const strength = clamp((0.155 + 0.845 * light ** 0.88) * coverage + 0.025 * (noise - 0.5) * coverage)
    visit({ cell, column, row, color, alpha, coverage, strength, noise })
  }
}
