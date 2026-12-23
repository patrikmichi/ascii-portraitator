import type { StyleEffect } from '../../engine'
import { columnsParam, invertParam, level, squareGrid, style, toneCells } from './common'

export const posterInk: StyleEffect = style({
  id: 'poster-ink',
  label: 'Poster ink',
  solid: true,
  params: [
    columnsParam(188),
    { id: 'tones', label: 'Tones', type: 'number', default: 6, min: 2, max: 10, step: 1, integer: true, primary: true },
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
vec4 effect(vec2 position) {
  ivec2 cell = cellAt(position);
  return cellCoverage(cell) == 0.0 ? vec4(0.0) : vec4(cellColor(cell, 0), 1.0);
}`,
})
