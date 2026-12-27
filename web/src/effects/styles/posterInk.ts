import type { StyleEffect } from '../../engine'
import { columnsParam, invertParam, level, ratioParam, squareGrid, style, toneCells } from './common'

export const posterInk: StyleEffect = style({
  id: 'poster-ink',
  label: 'Poster ink',
  solid: true,
  params: [
    columnsParam(188),
    { id: 'tones', label: 'Tones', type: 'number', default: 6, min: 2, max: 10, step: 1, integer: true, primary: true },
    ratioParam('outlines', 'Tone outlines', 0, 0, 1),
    invertParam,
  ],
  // As many colors as there are tones above the background.
  swatches: ({ tones }) => Math.max(2, (tones as number) - 1),
  grid: ({ columns }, aspect) => squareGrid(columns as number, aspect),
  cells: (context) => {
    const steps = (context.params.tones as number) - 1
    return toneCells(context, { antialias: true }, ({ color, coverage, strength }) => [
      level(strength),
      context.painter.paint(color, coverage, Math.round(strength * steps) / steps),
    ])
  },
  shader: `
uniform float u_tones;
uniform float u_outlines;

float toneOf(ivec2 cell) {
  return floor(float(cellIndex(clamp(cell, ivec2(0), u_grid - 1))) / 255.0 * (u_tones - 1.0) + 0.5);
}
vec4 effect(vec2 position) {
  ivec2 cell = cellAt(position);
  if (cellCoverage(cell) == 0.0) return vec4(0.0);
  vec3 color = cellColor(cell, 0);
  if (u_outlines > 0.0) {
    // A line on the side of a cell where the neighbor has another tone.
    vec2 size = cellSize();
    vec2 q = position - vec2(cell) * size;
    float own = toneOf(cell);
    bool line = (q.x < size.x * 0.34 && toneOf(cell - ivec2(1, 0)) != own) ||
      (q.y < size.y * 0.34 && toneOf(cell - ivec2(0, 1)) != own);
    if (line) color *= 1.0 - u_outlines;
  }
  return vec4(color, 1.0);
}`,
})
