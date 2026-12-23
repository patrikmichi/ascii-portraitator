import type { StyleEffect } from '../../engine'
import { columnsParam, invertParam, level, ratioParam, squareGrid, style, toneCells } from './common'

/** Flat rectangles of tone. */
const blocks = (
  id: string,
  label: string,
  columns: number,
  rows: (columns: number, aspect: number) => number,
): StyleEffect =>
  style({
    id,
    label,
    solid: true,
    params: [columnsParam(columns), ratioParam('gap', 'Gap', 0, 0, 0.4), invertParam],
    grid: (params, aspect) => ({ columns: params.columns as number, rows: rows(params.columns as number, aspect) }),
    cells: (context) =>
      toneCells(context, { antialias: true }, ({ color, coverage, strength }) => [
        level(strength),
        context.painter.paint(color, coverage, strength),
      ]),
    shader: `
uniform float u_gap;
vec4 effect(vec2 position) {
  ivec2 cell = cellAt(position);
  if (cellCoverage(cell) == 0.0) return vec4(0.0);
  float ink = 1.0;
  if (u_gap > 0.0) {
    vec2 size = cellSize();
    vec2 inset = vec2(min(size.x, size.y) * u_gap * 0.5);
    ink = rect(position - vec2(cell) * size, inset, size - inset);
  }
  return vec4(cellColor(cell, 0), ink);
}`,
  })

// Two rows for each square, the halves of a text cell.
export const halfBlock = blocks('half-block', 'Half-block glyphs', 112, (columns, aspect) =>
  Math.max(2, 2 * Math.round((columns * aspect) / 2)),
)
export const fullBlock = blocks('full-block', 'Full-block glyphs', 92, (columns, aspect) =>
  squareGrid(columns, aspect).rows,
)
