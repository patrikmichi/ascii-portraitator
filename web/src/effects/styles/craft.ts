import { luma, type CellContext, type Rgb } from '../../engine'
import { toned } from './field'

const step = (value: number, size: number) => Math.round(value / size) * size

/**
 * The color a cell's piece has: makers of bricks, beads and thread offer only so many shades.
 * Lightness and hue are rounded apart, so that grays stay gray.
 */
export function stocked(painter: CellContext['painter'], color: Rgb, strength: number, coverage: number): Rgb {
  const picked = toned(painter, color, Math.min(1, strength / coverage))
  const gray = luma(picked) * 255
  const light = step(gray, 24)
  const [red, , blue] = picked.map((channel) => step(channel - gray, 24))
  const green = -(0.2126 * red! + 0.0722 * blue!) / 0.7152
  return [red!, green, blue!].map((hue) => Math.max(0, Math.min(255, Math.round(light + hue)))) as [number, number, number]
}
