import type { StyleEffect } from '../../engine'
import { columnsParam, invertParam, level, ratioParam, squareGrid, style, toneCells } from './common'

export const voxel: StyleEffect = style({
  id: 'voxel',
  label: 'Voxel cubes',
  solid: true,
  params: [
    columnsParam(78),
    ratioParam('depth', 'Depth', 0.23, 0, 0.35),
    ratioParam('topShade', 'Top brightness', 1, 0.4, 1.6),
    ratioParam('lightShade', 'Light side brightness', 1, 0.4, 1.6),
    ratioParam('darkShade', 'Dark side brightness', 1, 0.4, 1.6),
    ratioParam('outline', 'Outline', 0, 0, 1),
    { id: 'flipLight', label: 'Light from the right', type: 'boolean', default: false, primary: true },
    invertParam,
  ],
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
uniform float u_topShade;
uniform float u_lightShade;
uniform float u_darkShade;
uniform float u_outline;
uniform float u_flipLight;

/** A face's color, shaded, and darkened along its border, which is \`within\` pixels away. */
vec3 faceColor(vec3 color, float shade, float within, float width) {
  color = clamp(color * shade, 0.0, 1.0);
  return u_outline > 0.0 ? mix(color, color * 0.12, clamp(u_outline * width * 0.09 - within + 0.5, 0.0, 1.0)) : color;
}
float inQuad(vec2 point, vec2 a, vec2 b, vec2 c, vec2 d) {
  return -max(max(edge(point, a, b), edge(point, b, c)), max(edge(point, c, d), edge(point, d, a)));
}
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
    // The cube spans from 0 to here, so mirroring it moves the dark side to the left.
    if (u_flipLight == 1.0) q.x = back * w - q.x;
    float front = back * w - deep;
    float face = top + rise;
    if (u_depth > 0.0) {
      vec2 a = vec2(front, face), b = vec2(back * w, top), c = vec2(back * w, bottom - rise), d = vec2(front, bottom);
      float side = quad(q, a, b, c, d);
      layer = over(layer, faceColor(cellColor(cell, 1), u_darkShade, inQuad(q, a, b, c, d), w), side);
      vec2 e = vec2(0.0, face), f = vec2(deep, top);
      float lid = quad(q, e, f, b, a);
      layer = over(layer, faceColor(cellColor(cell, 2), u_topShade, inQuad(q, e, f, b, a), w), lid);
    }
    float within = min(min(q.x, front - q.x), min(q.y - face, bottom - q.y));
    layer = over(layer, faceColor(cellColor(cell, 0), u_lightShade, within, w), rect(q, vec2(0.0, face), vec2(front, bottom)));
  }
  return layer;
}`,
})
