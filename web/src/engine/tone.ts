import type { Bitmap } from './bitmap'
import { clamp, lumaOf, type Painter, type Rgb } from './color'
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

/** How strongly a style takes the picture. */
export interface Intensity {
  /** -1 to 1: how much lighter or darker the style sees the photo. */
  brightness: number
  /** -1 to 1: how far apart it sets light and dark. */
  contrast: number
  /** The share of the subject's cells that are marked, 0 to 1. The faintest are left out first. */
  coverage: number
}

export const usualIntensity: Intensity = { brightness: 0, contrast: 0, coverage: 1 }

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

/** A value from 0 to 1 after brightness and contrast. */
function shifted(value: number, { brightness, contrast }: Intensity): number {
  const gain = contrast > 0 ? 1 + 2 * contrast : 1 + contrast
  return clamp((value + brightness / 2 - 0.5) * gain + 0.5)
}

/** Ordered dither moves a cell this far across the edge of the coverage, so that the edge breaks up. */
const feather = 0.08

/**
 * Calls `visit` for every sample that the subject covers, with its tone. The painter's
 * intensity shifts the tones, and the colors too in the photo color modes, which take them
 * from the samples. Samples outside its coverage are not visited.
 */
export function eachTone(samples: Bitmap, painter: Painter, visit: (tone: Tone) => void, invert = false): void {
  const { lower, upper } = toneRange(samples)
  const { width, height, data } = samples
  const intensity = painter.intensity ?? usualIntensity
  const shifts = intensity.brightness !== 0 || intensity.contrast !== 0
  const lightInk = painter.lightInk !== invert
  const thresholdOf = (cell: number) => (bayer[(Math.floor(cell / width) % 4) * 4 + ((cell % width) % 4)]! + 0.5) / 16
  const lightOf = (cell: number) => {
    const i = cell * 4
    let value = clamp((lumaOf(data[i]!, data[i + 1]!, data[i + 2]!) - lower) / (upper - lower))
    if (shifts) value = shifted(value, intensity)
    return lightInk ? value : 1 - value
  }
  let least = -Infinity
  if (intensity.coverage < 1) {
    const lights = new Float64Array(width * height)
    let count = 0
    for (let cell = 0; cell < width * height; cell++) {
      if (data[cell * 4 + 3]! >= 16) lights[count++] = lightOf(cell) + feather * (thresholdOf(cell) - 0.5)
    }
    const visible = lights.subarray(0, count)
    // What a cell has to reach to be among the share that is marked.
    least = intensity.coverage > 0 ? nth(visible, Math.floor((count - 1) * (1 - intensity.coverage))) : Infinity
  }
  for (let cell = 0; cell < width * height; cell++) {
    const i = cell * 4
    const alpha = data[i + 3]!
    if (alpha < 16) continue
    const column = cell % width
    const row = Math.floor(cell / width)
    let color: Rgb = [data[i]!, data[i + 1]!, data[i + 2]!]
    const coverage = (alpha / 255) ** 0.75
    const noise = thresholdOf(cell)
    const light = lightOf(cell)
    if (light + feather * (noise - 0.5) < least) continue
    if (shifts && painter.photo) {
      color = color.map((channel) => Math.round(shifted(channel / 255, intensity) * 255)) as [number, number, number]
    }
    const strength = clamp((0.155 + 0.845 * light ** 0.88) * coverage + 0.025 * (noise - 0.5) * coverage)
    visit({ cell, column, row, color, alpha, coverage, strength, noise })
  }
}
