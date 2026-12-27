import type { StyleEffect } from '../../engine'
import { columnsParam, invertParam, ratioParam, style, toneCells } from './common'
import { stocked } from './craft'

export const knit: StyleEffect = style({
  id: 'knit',
  label: 'Knit',
  solid: true,
  params: [columnsParam(68), ratioParam('weight', 'Yarn width', 1, 0.75, 1.25), ratioParam('twist', 'Yarn twist', 1, 0, 5), invertParam],
  // Stitches are wider than tall.
  grid: ({ columns }, aspect) => ({
    columns: columns as number,
    rows: Math.max(1, Math.round((columns as number) * aspect * 1.2)),
  }),
  cells: (context) =>
    toneCells(context, { antialias: true }, ({ color, coverage, strength }) => [
      0,
      stocked(context.painter, color, strength, coverage),
    ]),
  // Each stitch is a V of two plump loops of yarn, tucked under the row above.
  shader: `
uniform float u_weight;
uniform float u_twist;
vec4 effect(vec2 position) {
  vec2 size = cellSize();
  ivec2 home = cellAt(position);
  vec4 layer = cellCoverage(home) == 0.0 ? vec4(0.0) : vec4(cellColor(home, 0) * 0.34, 1.0);
  for (int dy = 1; dy >= -1; dy--) {
    ivec2 cell = home + ivec2(0, dy);
    if (!inGrid(cell) || cellCoverage(cell) == 0.0) continue;
    vec2 q = (position - vec2(cell) * size) / size.x;
    float tall = size.y / size.x;
    for (int side = -1; side <= 1; side += 2) {
      vec2 middle = vec2(0.5 + float(side) * 0.235, tall * 0.5);
      vec2 along = normalize(vec2(-float(side) * 0.38, 0.92));
      vec2 away = q - middle;
      vec2 local = vec2(dot(away, vec2(along.y, -along.x)) / (0.215 * u_weight), dot(away, along) / (0.66 * tall + 0.08));
      float far = length(local);
      float ink = clamp((1.0 - far) * 0.215 * size.x * u_weight + 0.5, 0.0, 1.0);
      if (ink == 0.0) continue;
      float twist = sin((local.y * 7.0 + local.x * 2.6 * float(side)) * 2.0);
      float round_ = sqrt(max(0.0, 1.0 - local.x * local.x * 0.85));
      float shade = (0.52 + 0.55 * round_) * (1.0 - 0.22 * local.y * local.y) + 0.07 * u_twist * twist;
      layer = over(layer, clamp(cellColor(cell, 0) * shade, 0.0, 1.0), ink);
    }
  }
  return layer;
}`,
})
