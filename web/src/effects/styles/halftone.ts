import type { StyleEffect } from '../../engine'
import { columnsParam, invertParam, level, ratioParam, squareGrid, style, toneCells } from './common'

export const halftone: StyleEffect = style({
  id: 'halftone',
  label: 'Halftone dots',
  params: [columnsParam(100), ratioParam('dot', 'Dot size', 0.48, 0.3, 0.75), invertParam],
  grid: ({ columns }, aspect) => squareGrid(columns as number, aspect),
  cells: (context) =>
    toneCells(context, { antialias: true }, ({ color, coverage, strength }) => [
      level(strength),
      context.painter.paint(color, coverage, (0.68 + 0.32 * strength) * coverage, 0.12),
    ]),
  // Large dots reach into the cells around, so those are drawn here too, in reading order.
  shader: `
uniform float u_dot;
vec4 effect(vec2 position) {
  vec2 size = cellSize();
  ivec2 home = cellAt(position);
  vec4 layer = vec4(0.0);
  for (int dy = -1; dy <= 1; dy++) {
    for (int dx = -1; dx <= 1; dx++) {
      ivec2 cell = home + ivec2(dx, dy);
      if (!inGrid(cell) || cellCoverage(cell) == 0.0) continue;
      float radius = u_dot * size.x * sqrt(strengthOf(cell));
      layer = over(layer, cellColor(cell, 0), disc(position, (vec2(cell) + 0.5) * size, radius));
    }
  }
  return layer;
}`,
})
