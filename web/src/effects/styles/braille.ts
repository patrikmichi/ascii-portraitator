import type { StyleEffect } from '../../engine'
import { columnsParam, invertParam, ratioParam, style, toneCells } from './common'

export const braille: StyleEffect = style({
  id: 'braille',
  label: 'Braille dots',
  params: [columnsParam(78), ratioParam('dot', 'Dot size', 0.32, 0.15, 0.5), ratioParam('fill', 'More or fewer dots', 0, -0.4, 0.4), invertParam],
  // The grid holds dots: a character is two wide and four high.
  grid: ({ columns }, aspect) => ({
    columns: (columns as number) * 2,
    rows: Math.max(4, 4 * Math.round(((columns as number) * aspect) / 2)),
  }),
  cells: (context) =>
    toneCells(context, { draws: ([dot]) => dot > 0 }, ({ color, coverage, strength, noise }) =>
      strength + (context.params.fill as number) > noise
        ? [255, context.painter.paint(color, coverage, 0.65 + 0.35 * strength, 0.12)]
        : [0, context.painter.paint(color, coverage, 0)],
    ),
  shader: `
uniform float u_dot;
vec4 effect(vec2 position) {
  ivec2 cell = cellAt(position);
  if (cellCoverage(cell) == 0.0 || cellIndex(cell) == 0u) return vec4(0.0);
  vec2 size = cellSize();
  float ink = disc(position - vec2(cell) * size, size * 0.5, u_dot * min(size.x, size.y));
  return vec4(cellColor(cell, 0), ink);
}`,
})
