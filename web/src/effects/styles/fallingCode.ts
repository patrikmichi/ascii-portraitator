import { createCellGrid, eachTone, noMarks, hash, setCell, type StyleEffect } from '../../engine'
import { columnsParam, invertParam, level, ratioParam, isBlank, style } from './common'
import { textGrid } from './textGrid'

const symbols = ' 0123456789ZXKVTYHЖИЯЛФЭ:.=*+-<>¦|╎'

export const fallingCode: StyleEffect = style({
  id: 'falling-code',
  label: 'Falling code',
  // The symbols are random, only their light follows the photo.
  solid: true,
  params: [
    columnsParam(78),
    ratioParam('trail', 'Trail length', 0.5, 0, 1),
    ratioParam('glow', 'Glow', 0.55, 0, 1),
    invertParam,
    { id: 'rate', label: 'Falls a second', type: 'number', default: 0, min: 0, max: 3, motion: true },
  ],
  planes: 2,
  grid: textGrid,
  characters: () => symbols,
  // Each column has its own falls: symbols brighten downward to a bright head, then start over.
  cells: ({ columns, rows, seed, cycle = 0, painter, params, sample }) => {
    const glyphs = [...symbols]
    const grid = createCellGrid(columns, rows, glyphs, 2)
    const marked = noMarks(columns * rows)
    const unseen = noMarks(columns * rows)
    eachTone(
      sample(columns, rows),
      painter,
      ({ cell, column, row, color, alpha, coverage, strength }) => {
        const long = Math.round(5 + (params.trail as number) * 30 * (0.5 + hash(seed, column, 11)))
        // Moving, each column's trail falls its own length in one repeat.
        const step = (row + Math.floor(hash(seed, column, 12) * long) + long - Math.floor(cycle * long)) % long
        const along = step / (long - 1)
        const head = step === long - 1
        const bright = head ? 1 : 0.08 + 0.92 * along ** 1.7
        const lit = strength * (0.35 + 0.85 * bright) + (head ? 0.3 * strength : 0)
        const index = 1 + Math.floor(hash(seed, column, row) * (glyphs.length - 1))
        const paint = painter.paint(color, coverage, Math.min(1, lit), head ? 0.6 : (bright - 1) * 0.6)
        setCell(grid, cell, index, alpha, paint, [level(head ? 1 : bright * 0.6), 0, 0])
        const among = isBlank(painter, paint) ? unseen : marked
        among[cell] = strength
      },
      params.invert === true,
    )
    grid.marks = { strength: marked, unseen }
    return grid
  },
  // A blurred copy of each symbol, from a coarse level of the atlas, glows around it.
  shader: `
uniform float u_glow;
vec4 effect(vec2 position) {
  ivec2 cell = cellAt(position);
  if (!drawn(cell)) return vec4(0.0);
  vec2 q = position / cellSize() - vec2(cell);
  uint index = cellIndex(cell);
  float ink = crispGlyph(index, q);
  float halo = textureLod(u_atlas, vec3(q, float(index)), 3.5).r * cellColor(cell, 1).r * u_glow;
  vec3 color = cellColor(cell, 0);
  return vec4(color, max(ink, halo));
}`,
})
