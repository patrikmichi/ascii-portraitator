import type { StyleEffect } from '../../engine'
import { columnsParam, invertParam, ratioParam, squareGrid, style, toneCells } from './common'

/** Punctuation as 7 × 8 bitmaps from the lightest to the densest, a row per number, the low bit left. */
const stamps = [
  [0, 0, 0, 0, 0, 0, 0, 0],
  [0, 0, 0, 0, 8, 12, 0, 0],
  [0, 0, 0, 0, 8, 12, 12, 0],
  [0, 0, 12, 0, 8, 12, 0, 0],
  [0, 0, 12, 0, 0, 28, 12, 0],
  [0, 0, 0, 127, 0, 0, 0, 0],
  [0, 8, 8, 126, 8, 0, 0, 0],
  [0, 0, 62, 0, 62, 0, 0, 0],
  [0, 8, 42, 28, 42, 8, 0, 0],
  [6, 9, 14, 54, 72, 48, 0, 0],
  [40, 126, 52, 20, 63, 10, 0, 0],
  [24, 102, 123, 69, 121, 3, 14, 0],
]

export const pixel: StyleEffect = style({
  id: 'pixel',
  label: 'Pixel punctuation',
  params: [columnsParam(70), ratioParam('tile', 'Tile', 1, 0, 1), ratioParam('mark', 'Mark size', 1, 0.5, 1.25), invertParam],
  planes: 2,
  grid: ({ columns }, aspect) => squareGrid(columns as number, aspect),
  cells: (context) =>
    toneCells(context, { planes: 2 }, ({ color, coverage, strength, noise }) => [
      Math.min(11, 1 + Math.floor(strength * 9) + Number(noise > 13 / 16)),
      context.painter.paint(color, coverage, 0.47 * coverage + 0.53 * strength, 0.22),
      context.painter.paint(color, coverage, 0.09 * coverage + (0.65 * Math.round(strength * 5)) / 5, -0.26),
    ]),
  shader: `
uniform float u_tile;
uniform float u_mark;
const int stamps[${stamps.length * 8}] = int[](${stamps.flat().join(', ')});

float stamp(uint index, vec2 point, float unit) {
  ivec2 bit = ivec2(floor(point / unit)) - ivec2(1, 0);
  if (bit.x < 0 || bit.x > 6 || bit.y < 0 || bit.y > 7) return 0.0;
  return float((stamps[int(index) * 8 + bit.y] >> bit.x) & 1);
}
vec4 effect(vec2 position) {
  ivec2 cell = cellAt(position);
  if (cellCoverage(cell) == 0.0) return vec4(0.0);
  vec2 q = position - vec2(cell) * cellSize();
  float unit = cellSize().x / 9.0 * u_mark;
  // Marks of another size stay in the middle of their tile.
  q -= cellSize() * 0.5 * (1.0 - u_mark);
  float ink = 0.0;
  for (int i = 0; i < 4; i++) {
    ink += 0.25 * stamp(cellIndex(cell), q + vec2(i & 1, i >> 1) * 0.5 - 0.25, unit);
  }
  return over(vec4(cellColor(cell, 1), u_tile), cellColor(cell, 0), ink);
}`,
})
