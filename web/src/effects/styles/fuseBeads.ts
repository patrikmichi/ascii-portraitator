import type { StyleEffect } from '../../engine'
import { columnsParam, invertParam, ratioParam, squareGrid, style, toneCells } from './common'
import { stocked } from './craft'

export const fuseBeads: StyleEffect = style({
  id: 'fuse-beads',
  label: 'Fuse beads',
  solid: true,
  params: [columnsParam(64), ratioParam('hole', 'Hole size', 0.47, 0.2, 0.6), ratioParam('melt', 'Melt', 0.4, 0, 1), invertParam],
  grid: ({ columns }, aspect) => squareGrid(columns as number, aspect),
  cells: (context) =>
    toneCells(context, { antialias: true }, ({ color, coverage, strength }) => [
      0,
      stocked(context.painter, color, strength, coverage),
    ]),
  // Plastic tubes seen from above. Heat spreads them into rounded squares that fuse together.
  shader: `
uniform float u_hole;
uniform float u_melt;
vec4 effect(vec2 position) {
  ivec2 cell = cellAt(position);
  if (cellCoverage(cell) == 0.0) return vec4(0.0);
  vec2 size = cellSize();
  float half_ = size.x * 0.5;
  vec2 p = position - (vec2(cell) + 0.5) * size;
  float reach = half_ * (0.93 + 0.09 * u_melt);
  float corner = reach * (1.0 - 0.62 * u_melt);
  vec2 past = abs(p) - reach + corner;
  float outer = length(max(past, 0.0)) + min(max(past.x, past.y), 0.0) - corner;
  float radius = length(p);
  float inner = half_ * u_hole * (1.0 - 0.3 * u_melt);
  float ink = clamp(0.5 - outer, 0.0, 1.0) * clamp(radius - inner + 0.5, 0.0, 1.0);
  vec2 toward = p / max(radius, 0.001);
  float facing = dot(toward, vec2(-0.6, -0.8));
  float ring = (radius - inner) / max(reach - inner, 1.0);
  // The wall of the tube is round, more so before it melts.
  float shade = 1.0 + facing * (0.26 - 0.14 * u_melt) * (ring * 2.0 - 1.0);
  shade -= 0.16 * clamp(1.0 + outer / (size.x * 0.12), 0.0, 1.0);
  float gloss = max(0.0, 1.0 - length(p / half_ - vec2(-0.36, -0.46)) * 3.2);
  vec3 color = clamp(cellColor(cell, 0) * shade + gloss * 0.45, 0.0, 1.0);
  return vec4(color, ink);
}`,
})
