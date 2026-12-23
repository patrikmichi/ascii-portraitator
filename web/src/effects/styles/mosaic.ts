import { hash, type StyleEffect } from '../../engine'
import { columnsParam, invertParam, level, ratioParam, squareGrid, style, toneCells } from './common'

export const mosaic: StyleEffect = style({
  id: 'mosaic',
  label: 'Tile mosaic',
  solid: true,
  params: [
    columnsParam(64),
    ratioParam('gap', 'Grout', 0.1, 0, 0.3),
    ratioParam('irregularity', 'Irregularity', 0.5, 0, 1),
    invertParam,
  ],
  grid: ({ columns }, aspect) => squareGrid(columns as number, aspect),
  // Every tile is fired a little differently.
  cells: (context) =>
    toneCells(context, { antialias: true }, ({ color, coverage, strength, column, row }) => {
      const shade = hash(context.seed, column, row) - 0.5
      const paint = context.painter.paint(color, coverage, strength + shade * 0.14, shade * 0.22)
      return [level(strength), paint]
    }),
  // Rounded tiles, each turned and moved a little, with light from the upper left on their rims.
  shader: `
uniform float u_gap;
uniform float u_irregularity;
vec4 effect(vec2 position) {
  ivec2 cell = cellAt(position);
  if (cellCoverage(cell) == 0.0) return vec4(0.0);
  vec2 size = cellSize();
  vec3 chance = vec3(hash(cell), hash(cell + ivec2(1000, 0)), hash(cell + ivec2(0, 1000))) - 0.5;
  float turn = chance.z * 0.3 * u_irregularity;
  mat2 rotation = mat2(cos(turn), sin(turn), -sin(turn), cos(turn));
  vec2 q = position - (vec2(cell) + 0.5 + chance.xy * 0.08 * u_irregularity) * size;
  q = q * rotation;
  vec2 halfSize = size * 0.5 * (1.0 - u_gap);
  float corner = min(halfSize.x, halfSize.y) * 0.3;
  vec2 past = abs(q) - halfSize + corner;
  float outside = length(max(past, 0.0)) + min(max(past.x, past.y), 0.0) - corner;
  float ink = clamp(0.5 - outside, 0.0, 1.0);
  float rim = smoothstep(-0.22 * size.x, 0.0, outside);
  float facing = dot(normalize(q + 0.001), normalize(vec2(-0.7, -0.7)));
  vec3 color = cellColor(cell, 0) * (1.0 + rim * facing * 0.28);
  return vec4(clamp(color, 0.0, 1.0), ink);
}`,
})
