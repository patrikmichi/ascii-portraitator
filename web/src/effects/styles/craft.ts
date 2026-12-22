import { luma, type CellContext, type Rgb } from '../../engine'
import { toned } from './field'

/** Steps of lightness apart. */
const step = 24

/**
 * The color a cell's piece has: makers of bricks, beads and thread offer only so many shades.
 * Only lightness is rounded, so that hues stay true and grays stay gray.
 */
export function stocked(painter: CellContext['painter'], color: Rgb, strength: number, coverage: number): Rgb {
  const picked = toned(painter, color, Math.min(1, strength / coverage))
  const gray = luma(picked) * 255
  const shift = Math.round(gray / step) * step - gray
  return picked.map((channel) => Math.max(0, Math.min(255, Math.round(channel + shift)))) as [number, number, number]
}
