import type { StyleEffect } from '../../engine'
import { columnsParam, invertParam, level, ratioParam, isBlank, style, toneCells } from './common'

export const hexMosaic: StyleEffect = style({
  id: 'hex-mosaic',
  label: 'Hex mosaic',
  solid: true,
  params: [columnsParam(76), ratioParam('gap', 'Gap', 0, 0, 0.3), ratioParam('bevel', 'Raised tiles', 0, 0, 1), invertParam],
  // Every other cell is a tile, shifted by one from row to row, so tiles sit two cells wide.
  grid: ({ columns }, aspect) => ({
    columns: (columns as number) * 2,
    rows: Math.max(1, Math.round(((columns as number) * aspect * 2) / Math.sqrt(3))),
  }),
  cells: (context) =>
    toneCells(context, { antialias: true, draws: ([, color]) => !isBlank(context.painter, color!) }, ({ color, coverage, strength, column, row }) =>
      column % 2 === row % 2 ? [level(strength), context.painter.paint(color, coverage, strength)] : undefined,
    ),
  shader: `
uniform float u_gap;
uniform float u_bevel;

float hexagon(vec2 point, vec2 reach) {
  vec2 p = abs(point);
  vec2 normal = normalize(vec2(reach.y * 0.5, reach.x));
  float outside = max(p.x - reach.x, dot(p - vec2(0.0, reach.y), normal));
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
      vec2 reach = size * vec2(0.95, 0.63) * (1.0 - u_gap);
      vec2 point = position - (vec2(cell) + 0.5) * size;
      vec3 color = cellColor(cell, 0);
      // Light from the upper left: the near side of a raised tile is bright, the far one dark.
      if (u_bevel > 0.0) color = clamp(color * (1.0 - u_bevel * 0.55 * clamp(dot(point / reach, vec2(0.6, 0.8)), -1.0, 1.0)), 0.0, 1.0);
      layer = over(layer, color, hexagon(point, reach));
    }
  }
  return layer;
}`,
})
