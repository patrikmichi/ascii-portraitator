import type { StyleEffect } from '../../engine'
import { columnsParam, invertParam, level, ratioParam, squareGrid, style, toneCells } from './common'

export const scanlines: StyleEffect = style({
  id: 'scanlines',
  label: 'Scanline bands',
  params: [columnsParam(98), ratioParam('weight', 'Line weight', 1, 0.3, 1.4), ratioParam('wash', 'Color between lines', 0, 0, 1), invertParam],
  grid: ({ columns }, aspect) => squareGrid(columns as number, aspect, 0.86),
  cells: (context) =>
    toneCells(context, { antialias: true }, ({ color, coverage, strength }) => [
      level(strength),
      context.painter.paint(color, coverage, (0.52 + 0.48 * strength) * coverage, 0.1),
    ]),
  shader: `
uniform float u_weight;
uniform float u_wash;
vec4 effect(vec2 position) {
  ivec2 cell = cellAt(position);
  if (cellCoverage(cell) == 0.0) return vec4(0.0);
  vec2 size = cellSize();
  float thickness = min(1.0, (0.1 + 0.7 * strengthOf(cell)) * u_weight) * size.y;
  float middle = (float(cell.y) + 0.5) * size.y;
  float ink = clamp(min(middle + thickness * 0.5, position.y + 0.5) - max(middle - thickness * 0.5, position.y - 0.5), 0.0, 1.0);
  return vec4(cellColor(cell, 0), ink + (1.0 - ink) * u_wash * 0.6);
}`,
})
