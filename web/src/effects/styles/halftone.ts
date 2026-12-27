import type { StyleEffect } from '../../engine'
import { columnsParam, invertParam, level, ratioParam, squareGrid, style, toneCells } from './common'

export const halftone: StyleEffect = style({
  id: 'halftone',
  label: 'Halftone dots',
  params: [
    columnsParam(100),
    ratioParam('dot', 'Dot size', 0.48, 0.3, 0.75),
    {
      id: 'shape',
      label: 'Dot shape',
      type: 'choice',
      default: 'round',
      options: [
        { value: 'round', label: 'Round' },
        { value: 'square', label: 'Square' },
        { value: 'diamond', label: 'Diamond' },
        { value: 'bar', label: 'Bars' },
      ],
      primary: true,
    },
    invertParam,
  ],
  grid: ({ columns }, aspect) => squareGrid(columns as number, aspect),
  cells: (context) =>
    toneCells(context, { antialias: true, draws: ([dot]) => dot > 0 }, ({ color, coverage, strength }) => [
      level(strength),
      context.painter.paint(color, coverage, (0.68 + 0.32 * strength) * coverage, 0.12),
    ]),
  // Large dots reach into the cells around, so those are drawn here too, in reading order.
  shader: `
uniform float u_dot;
uniform float u_shape;

/** Coverage of the dot of a radius around a middle: round, square, diamond or a standing bar. */
float mark(vec2 point, vec2 middle, float radius) {
  if (u_shape == 0.0) return disc(point, middle, radius);
  vec2 away = abs(point - middle);
  float outside = u_shape == 1.0 ? max(away.x, away.y) - radius * 0.89
    : u_shape == 2.0 ? (away.x + away.y - radius * 1.25) * 0.7071
    : max(away.x - radius * 0.62, away.y - cellSize().y * 0.5);
  return clamp(0.5 - outside, 0.0, 1.0);
}
vec4 effect(vec2 position) {
  vec2 size = cellSize();
  ivec2 home = cellAt(position);
  vec4 layer = vec4(0.0);
  for (int dy = -1; dy <= 1; dy++) {
    for (int dx = -1; dx <= 1; dx++) {
      ivec2 cell = home + ivec2(dx, dy);
      if (!inGrid(cell) || cellCoverage(cell) == 0.0) continue;
      float radius = u_dot * size.x * sqrt(strengthOf(cell));
      layer = over(layer, cellColor(cell, 0), mark(position, (vec2(cell) + 0.5) * size, radius));
    }
  }
  return layer;
}`,
})
