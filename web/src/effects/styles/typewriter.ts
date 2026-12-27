import { createCellGrid, eachTone, noMarks, hash, setCell, type StyleEffect } from '../../engine'
import { columnsParam, invertParam, ratioParam, style } from './common'
import { textGrid } from './textGrid'

/** What one strike of a key can show, from the lightest to the densest. */
const ramp = ' .,:-;+=ivcsxoaeunkhdbHBMW'
/** Letters struck over the first one to darken it. */
const over = 'xXoOHNZ='
const characters = [...new Set(ramp + over)].join('')

export const typewriter: StyleEffect = style({
  id: 'typewriter',
  label: 'Typewriter',
  params: [
    columnsParam(96),
    { id: 'strikes', label: 'Strikes', type: 'number', default: 3, min: 1, max: 3, step: 1, integer: true, primary: true },
    ratioParam('wear', 'Ribbon wear', 0.6, 0, 1),
    invertParam,
  ],
  planes: 3,
  grid: textGrid,
  characters: () => characters,
  // Dark tones are typed over. The further planes hold the letters struck on top.
  cells: ({ columns, rows, seed, painter, params, sample }) => {
    const glyphs = [...characters]
    const strikes = params.strikes as number
    const grid = createCellGrid(columns, rows, glyphs, strikes)
    const marked = noMarks(columns * rows)
    eachTone(
      sample(columns, rows),
      painter,
      ({ cell, column, row, color, alpha, coverage, strength, noise }) => {
        const last = ramp.length - 1
        const first = Math.min(last, Math.floor(strength ** (strikes > 1 ? 1.25 : 1) * last + noise))
        const worn = (params.wear as number) * hash(seed, column, row) * 0.45
        const paint = painter.paint(color, coverage, (0.7 + 0.3 * strength) * (1 - worn) * coverage, 0.12 - worn * 0.5)
        const struck = [1, 2].slice(0, strikes - 1).map((strike) => {
          const dense = strength > 0.34 + 0.24 * strike + 0.1 * hash(seed, cell, strike)
          const letter = over[Math.floor(hash(seed, cell, strike + 2) * over.length)]!
          return [dense ? glyphs.indexOf(letter) : 0, 0, 0] as const
        })
        setCell(grid, cell, glyphs.indexOf(ramp[first]!), alpha, paint, ...struck)
        // A space struck over with nothing shows nothing.
        if (ramp[first] !== ' ' || struck.some(([index]) => index)) marked[cell] = strength
      },
      params.invert === true,
    )
    grid.marks = { strength: marked }
    return grid
  },
  // Keys do not land quite where they should when a cell is struck again, and the ribbon is dry
  // in places.
  shader: `
uniform float u_strikes;
uniform float u_wear;
vec4 effect(vec2 position) {
  ivec2 cell = cellAt(position);
  if (cellCoverage(cell) == 0.0) return vec4(0.0);
  vec2 size = cellSize();
  float ink = 0.0;
  for (int i = 0; i < int(u_strikes); i++) {
    uint index = i == 0 ? cellIndex(cell) : uint(cellColor(cell, i).r * 255.0 + 0.5);
    if (index == 0u) continue;
    vec2 slip = vec2(hash(cell + ivec2(i * 400, 0)), hash(cell + ivec2(0, i * 400))) - 0.5;
    slip *= u_strikes > 1.0 ? vec2(0.2, 0.14) : vec2(0.0);
    float struck = crispGlyph(index, position / size - vec2(cell) - slip);
    ink = 1.0 - (1.0 - ink) * (1.0 - struck);
  }
  float grain = hash(ivec2(floor(position / max(1.0, size.x * 0.11))));
  float patchy = hash(ivec2(floor(position / (size * 0.45))) + 5000);
  ink *= 1.0 - u_wear * (0.45 * step(0.72, grain) + 0.3 * patchy * patchy);
  return vec4(cellColor(cell, 0), ink);
}`,
})
