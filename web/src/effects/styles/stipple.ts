import { hash, type StyleEffect } from '../../engine'
import { blueNoise, noiseSize } from './blueNoise'
import { columnsParam, invertParam, level, ratioParam, squareGrid, style, toneCells } from './common'

export const stipple: StyleEffect = style({
  id: 'stipple',
  label: 'Stipple',
  params: [
    columnsParam(150),
    ratioParam('dot', 'Dot size', 0.54, 0.35, 0.9),
    ratioParam('scatter', 'Scatter', 0.5, 0, 1),
    invertParam,
  ],
  grid: ({ columns }, aspect) => squareGrid(columns as number, aspect),
  // Darker tones get more dots, evenly spread by blue noise, and somewhat larger ones.
  cells: (context) => {
    const noise = blueNoise()
    const { seed } = context
    const shift = [Math.floor(hash(seed, 3, 0) * noiseSize), Math.floor(hash(seed, 4, 0) * noiseSize)] as const
    return toneCells(context, { draws: ([dot]) => dot > 0 }, ({ color, coverage, strength, column, row }) => {
      const threshold = noise[((row + shift[1]) % noiseSize) * noiseSize + ((column + shift[0]) % noiseSize)]!
      const dot = strength ** 1.8 * 0.9 > threshold
      return [dot ? level(strength) : 0, context.painter.paint(color, coverage, 0.7 + 0.3 * strength, 0.1)]
    })
  },
  // Dots leave their cells, so the cells around are drawn here too.
  shader: `
uniform float u_dot;
uniform float u_scatter;
vec4 effect(vec2 position) {
  vec2 size = cellSize();
  ivec2 home = cellAt(position);
  vec4 layer = vec4(0.0);
  for (int dy = -1; dy <= 1; dy++) {
    for (int dx = -1; dx <= 1; dx++) {
      ivec2 cell = home + ivec2(dx, dy);
      if (!inGrid(cell) || cellCoverage(cell) == 0.0 || cellIndex(cell) == 0u) continue;
      vec2 jitter = vec2(hash(cell), hash(cell + ivec2(1000, 0))) - 0.5;
      vec2 center = (vec2(cell) + 0.5 + jitter * u_scatter) * size;
      float radius = u_dot * size.x * (0.55 + 0.45 * strengthOf(cell));
      layer = over(layer, cellColor(cell, 0), disc(position, center, radius));
    }
  }
  return layer;
}`,
})
