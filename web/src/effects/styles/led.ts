import type { StyleEffect } from '../../engine'
import { columnsParam, invertParam, level, ratioParam, squareGrid, style, toneCells } from './common'

export const led: StyleEffect = style({
  id: 'led',
  label: 'LED matrix',
  params: [
    columnsParam(80),
    ratioParam('dot', 'Lamp size', 0.36, 0.25, 0.5),
    ratioParam('glow', 'Glow', 0.65, 0, 1),
    invertParam,
  ],
  planes: 2,
  grid: ({ columns }, aspect) => squareGrid(columns as number, aspect),
  // Lit and unlit color of each lamp.
  cells: (context) =>
    toneCells(context, { planes: 2, antialias: true }, ({ color, coverage, strength }) => [
      level(strength),
      context.painter.paint(color, coverage * (0.3 + 0.7 * strength), 0.3 + 0.7 * strength, 0.15),
      context.painter.paint(color, coverage * 0.18, 0.1),
    ]),
  // A lamp's glow spreads over the lamps around it.
  shader: `
uniform float u_dot;
uniform float u_glow;
vec4 effect(vec2 position) {
  vec2 size = cellSize();
  ivec2 home = cellAt(position);
  float radius = u_dot * min(size.x, size.y);
  vec3 light = vec3(0.0);
  float halo = 0.0;
  for (int dy = -2; dy <= 2; dy++) {
    for (int dx = -2; dx <= 2; dx++) {
      ivec2 cell = home + ivec2(dx, dy);
      if (!inGrid(cell) || cellCoverage(cell) == 0.0) continue;
      vec2 away = (position - (vec2(cell) + 0.5) * size) / size;
      float strength = strengthOf(cell);
      float amount = strength * strength * exp(-dot(away, away) * 1.6);
      light += cellColor(cell, 0) * amount;
      halo += amount;
    }
  }
  vec4 layer = halo > 0.0 ? vec4(light / halo, min(1.0, halo * u_glow * 0.55)) : vec4(0.0);
  if (cellCoverage(home) == 0.0) return layer;
  float lamp = disc(position, (vec2(home) + 0.5) * size, radius);
  float lit = smoothstep(0.1, 0.75, strengthOf(home));
  return over(layer, mix(cellColor(home, 1), cellColor(home, 0), lit), lamp);
}`,
})
