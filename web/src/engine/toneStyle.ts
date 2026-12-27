import { rgb, type Rgb } from './color'
import type { StyleEffect } from './effect'
import { createCellGrid, noMarks, setCell } from './grid'
import { eachTone } from './tone'

const ramp = ' .,:;-+=*%#@'

/** A plain brightness-to-mark style with a setting of every type. */
export const toneStyle: StyleEffect = {
  kind: 'style',
  id: 'tone',
  label: 'Tone',
  params: [
    { id: 'columns', label: 'Columns', type: 'number', default: 96, min: 24, max: 320, step: 1, integer: true, primary: true },
    {
      id: 'mark',
      label: 'Mark',
      type: 'choice',
      default: 'glyph',
      options: [
        { value: 'glyph', label: 'Characters' },
        { value: 'block', label: 'Blocks' },
      ],
      primary: true,
    },
    { id: 'characters', label: 'Characters, light to dense', type: 'text', default: ramp, maxLength: 64, primary: true },
    { id: 'invert', label: 'Invert', type: 'boolean', default: false },
    { id: 'tint', label: 'Tint', type: 'color', default: '#FFFFFF' },
  ],
  grid: (params, aspect) => {
    const columns = params.columns as number
    // Characters are taller than wide.
    return { columns, rows: Math.max(1, Math.round(columns * aspect * (params.mark === 'glyph' ? 2 / 3 : 1))) }
  },
  characters: (params) => (params.mark === 'glyph' ? (params.characters as string) || ramp : ''),
  cells: ({ params, columns, rows, painter, sample }) => {
    const glyphs = [...(toneStyle.characters?.(params) ?? '')]
    const grid = createCellGrid(columns, rows, glyphs)
    const tint = rgb(params.tint as string)
    const tinted = (color: Rgb) =>
      color.map((channel, i) => Math.round((channel * tint[i]!) / 255)) as [number, number, number]
    const samples = sample(columns, rows, !glyphs.length)
    const marked = noMarks(columns * rows)
    eachTone(
      samples,
      painter,
      ({ cell, color, alpha, coverage, strength, noise }) => {
        marked[cell] = strength
        if (glyphs.length) {
          const index = Math.min(glyphs.length - 1, Math.floor(strength * (glyphs.length - 1) + noise))
          const paint = painter.paint(color, coverage, (0.66 + 0.34 * strength) * coverage, 0.14)
          setCell(grid, cell, index, alpha, tinted(paint))
        } else {
          setCell(grid, cell, Math.round(strength * 255), alpha, tinted(painter.paint(color, coverage, strength)))
        }
      },
      params.invert as boolean,
    )
    grid.marks = { strength: marked }
    return grid
  },
  passes: [
    {
      shader: `
uniform float u_mark;
vec4 effect(vec2 position) {
  vec2 at = position * vec2(u_grid) / u_size;
  ivec2 cell = min(ivec2(at), u_grid - 1);
  if (cellCoverage(cell) == 0.0) return vec4(0.0);
  float ink = u_mark == 0.0 ? glyph(cellIndex(cell), at - vec2(cell)) : 1.0;
  return vec4(cellColor(cell, 0), ink);
}`,
    },
  ],
}
