import type { StyleEffect } from '../../engine'
import { columnsParam, invertParam, level, ratioParam, squareGrid, style, toneCells } from './common'

export const crosshatch: StyleEffect = style({
  id: 'crosshatch',
  label: 'Crosshatch',
  params: [
    columnsParam(68),
    ratioParam('weight', 'Line weight', 1, 0.4, 2),
    ratioParam('wash', 'Background wash', 1, 0, 1),
    invertParam,
  ],
  planes: 2,
  grid: ({ columns }, aspect) => squareGrid(columns as number, aspect),
  cells: (context) =>
    toneCells(context, { planes: 2, antialias: true }, ({ color, coverage, strength }) => [
      level(strength),
      context.painter.paint(color, coverage, (0.4 + 0.6 * strength) * coverage, 0.14),
      context.painter.paint(color, coverage, 0.37 * strength, -0.35),
    ]),
  // One stroke for light tones, more as the tone deepens.
  shader: `
uniform float u_weight;
uniform float u_wash;

float stroke(vec2 point, vec2 a, vec2 b, float width) {
  vec2 along = normalize(b - a);
  float at = dot(point - a, along);
  float across = abs(dot(point - a, vec2(along.y, -along.x)));
  float outside = max(across - width * 0.5, max(-at, at - distance(a, b)));
  return clamp(0.5 - outside, 0.0, 1.0);
}
vec4 effect(vec2 position) {
  ivec2 cell = cellAt(position);
  if (cellCoverage(cell) == 0.0) return vec4(0.0);
  vec2 size = cellSize();
  vec2 q = position - vec2(cell) * size;
  float strength = strengthOf(cell);
  float width = max(1.0, size.x * (0.055 + 0.11 * strength) * u_weight);
  float ink = stroke(q, size * vec2(0.09, 0.91), size * vec2(0.91, 0.09), width);
  if (strength > 0.36) {
    ink = max(ink, stroke(q, size * vec2(0.10, 0.50), size * vec2(0.50, 0.10), width));
    ink = max(ink, stroke(q, size * vec2(0.50, 0.90), size * vec2(0.90, 0.50), width));
  }
  if (strength > 0.65) ink = max(ink, stroke(q, size * 0.12, size * 0.88, width));
  return over(vec4(cellColor(cell, 1), u_wash), cellColor(cell, 0), ink);
}`,
})
