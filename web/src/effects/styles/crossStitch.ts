import { createCellGrid, eachTone, noMarks, setCell, type Rgb, type StyleEffect } from '../../engine'
import { columnsParam, invertParam, ratioParam, squareGrid, style } from './common'
import { stocked } from './craft'
import { paletteEnds } from './field'

const linen: Rgb = [228, 219, 196]

export const crossStitch: StyleEffect = style({
  id: 'cross-stitch',
  label: 'Cross-stitch',
  solid: true,
  params: [columnsParam(72), ratioParam('weight', 'Thread width', 1, 0.7, 1.35), ratioParam('cloth', 'Cloth', 1, 0, 1), invertParam],
  planes: 2,
  grid: ({ columns }, aspect) => squareGrid(columns as number, aspect),
  // The second plane holds the cloth: the recipe's background in its own palette, else linen.
  cells: ({ columns, rows, painter, params, sample }) => {
    const grid = createCellGrid(columns, rows, [], 2)
    const ends = paletteEnds(painter)
    const cloth = ends ? (painter.lightInk ? ends.dark : ends.light) : linen
    const marked = noMarks(columns * rows)
    eachTone(
      sample(columns, rows, true),
      painter,
      ({ cell, color, alpha, coverage, strength }) => {
        marked[cell] = strength
        setCell(grid, cell, 0, alpha, stocked(painter, color, strength, coverage), cloth)
      },
      params.invert === true,
    )
    grid.marks = { strength: marked }
    return grid
  },
  // Two threads cross over a woven cloth with a hole at every corner.
  shader: `
uniform float u_weight;
uniform float u_cloth;

/** A rounded thread from a to b: how much it covers, and how far off its middle the point is. */
vec2 thread(vec2 point, vec2 a, vec2 b, float half_) {
  vec2 along = b - a;
  float t = clamp(dot(point - a, along) / dot(along, along), 0.0, 1.0);
  vec2 away = point - a - along * t;
  float side = dot(away, normalize(vec2(-along.y, along.x))) / half_;
  return vec2(clamp(half_ - length(away) + 0.5, 0.0, 1.0), side);
}
vec4 effect(vec2 position) {
  ivec2 cell = cellAt(position);
  if (cellCoverage(cell) == 0.0) return vec4(0.0);
  vec2 size = cellSize();
  vec2 q = position - vec2(cell) * size;
  vec2 weave = abs(fract(q / size * 3.0) - 0.5);
  vec3 cloth = cellColor(cell, 1) * (1.0 - 0.14 * smoothstep(0.2, 0.5, max(weave.x, weave.y)));
  vec2 corner = min(q, size - q);
  cloth *= 1.0 - 0.45 * clamp(size.x * 0.13 - length(corner) + 0.5, 0.0, 1.0);
  vec4 layer = vec4(cloth, u_cloth);
  float half_ = size.x * 0.205 * u_weight;
  vec3 color = cellColor(cell, 0);
  for (int i = 0; i < 2; i++) {
    vec2 a = size * (i == 0 ? vec2(0.14, 0.14) : vec2(0.86, 0.14));
    vec2 b = size * (i == 0 ? vec2(0.86, 0.86) : vec2(0.14, 0.86));
    vec2 shadow = thread(q - size.x * 0.06, a, b, half_);
    layer = over(layer, vec3(0.0), shadow.x * 0.3);
    vec2 laid = thread(q, a, b, half_);
    // Round, with the twist of its strands.
    float twist = sin((q.x + (i == 0 ? q.y : -q.y)) / size.x * 17.0 + laid.y * 2.5);
    float shade = (i == 0 ? 0.86 : 1.0) * (1.0 - 0.3 * laid.y * laid.y + 0.07 * twist);
    vec3 lit = clamp(color * shade + 0.09 * max(0.0, 1.0 - 2.0 * abs(laid.y + 0.25)), 0.0, 1.0);
    layer = over(layer, lit, laid.x);
  }
  return layer;
}`,
})
