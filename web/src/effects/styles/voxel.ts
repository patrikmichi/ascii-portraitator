import type { StyleEffect } from '../../engine'
import { columnsParam, invertParam, level, ratioParam, squareGrid, style, toneCells } from './common'

export const voxel: StyleEffect = style({
  id: 'voxel',
  label: 'Voxel cubes',
  solid: true,
  params: [columnsParam(78), ratioParam('depth', 'Depth', 0.23, 0, 0.35), invertParam],
  planes: 3,
  grid: ({ columns }, aspect) => squareGrid(columns as number, aspect),
  // Front, side and top, lit from the upper left.
  cells: (context) =>
    toneCells(context, { planes: 3 }, ({ color, coverage, strength }) => [
      level(strength),
      context.painter.paint(color, coverage, strength),
      context.painter.paint(color, coverage, strength - 0.15 * coverage, -0.24),
      context.painter.paint(color, coverage, strength + 0.18 * coverage, 0.22),
    ]),
  // Cubes are as high as wide, which can reach into the row below.
  shader: `
uniform float u_depth;
vec4 effect(vec2 position) {
  vec2 size = cellSize();
  ivec2 home = cellAt(position);
  float w = size.x;
  float back = 0.92;
  float deep = u_depth * w;
  float rise = u_depth * 0.89 * w;
  float top = 0.055 * w;
  float bottom = 0.945 * w;
  vec4 layer = vec4(0.0);
  for (int dy = -1; dy <= 0; dy++) {
    ivec2 cell = home + ivec2(0, dy);
    if (!inGrid(cell) || cellCoverage(cell) == 0.0) continue;
    vec2 q = position - vec2(cell) * size;
    float front = back * w - deep;
    float face = top + rise;
    if (u_depth > 0.0) {
      float side = quad(q, vec2(front, face), vec2(back * w, top), vec2(back * w, bottom - rise), vec2(front, bottom));
      layer = over(layer, cellColor(cell, 1), side);
      float lid = quad(q, vec2(0.0, face), vec2(deep, top), vec2(back * w, top), vec2(front, face));
      layer = over(layer, cellColor(cell, 2), lid);
    }
    layer = over(layer, cellColor(cell, 0), rect(q, vec2(0.0, face), vec2(front, bottom)));
  }
  return layer;
}`,
})
