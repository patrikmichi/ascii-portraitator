/** Picks the character of a cell by where in the cell the picture is dark or light. */
import type { Atlas } from './font'

/** Cells and characters are compared in this many zones across and down. */
export const zones = 3
const count = zones * zones

/** A cell whose zones differ by less than this, as a standard deviation, is flat. */
const flat = 0.05
/** How much the amount of mark counts against its shape. */
const toneWeight = 3

/** How much of each zone each character of an atlas covers, 0 to 1, character after character. */
export function zoneCoverage({ width, height, data }: Atlas): Float32Array {
  const characters = data.length / (width * height)
  const covered = new Float32Array(characters * count)
  const pixels = new Float32Array(count)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const zone = Math.floor((y * zones) / height) * zones + Math.floor((x * zones) / width)
      pixels[zone] = pixels[zone]! + 1
      for (let c = 0; c < characters; c++) {
        covered[c * count + zone] = covered[c * count + zone]! + data[(c * height + y) * width + x]!
      }
    }
  }
  return covered.map((sum, i) => sum / (255 * pixels[i % count]!))
}

const mean = (values: ArrayLike<number>, from = 0) => {
  let sum = 0
  for (let i = from; i < from + count; i++) sum += values[i]!
  return sum / count
}

/**
 * Chooses among `candidates`, or all characters, for a cell with the given strength of mark in
 * each zone, row by row. A flat cell keeps `byTone`, the character its brightness alone gives.
 */
export function shapeMatcher(coverage: Float32Array) {
  const characters = coverage.length / count
  const tones = Array.from({ length: characters }, (_, c) => mean(coverage, c * count))
  const all = tones.map((_, c) => c)
  /** The most any character covers of a zone, which stands for full strength. */
  const full = coverage.reduce((most, value) => Math.max(most, value), 0)

  return (strengths: ArrayLike<number>, byTone: number, candidates: readonly number[] = all): number => {
    const level = mean(strengths)
    let variance = 0
    for (let z = 0; z < count; z++) variance += (strengths[z]! - level) ** 2
    if (variance / count < flat ** 2) return byTone
    let best = byTone
    let least = Infinity
    for (const c of candidates) {
      let shape = 0
      for (let z = 0; z < count; z++) {
        shape += (coverage[c * count + z]! - tones[c]! - full * (strengths[z]! - level)) ** 2
      }
      const error = shape / count + toneWeight * (tones[c]! - tones[byTone]!) ** 2
      if (error < least) {
        least = error
        best = c
      }
    }
    return best
  }
}
