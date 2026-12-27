import { createCellGrid, eachTone, noMarks, setCell, type StyleEffect } from '../../engine'
import { columnsParam, invertParam, level, ratioParam, style } from './common'

/** Samples along a line for each line across the image. */
const fine = 6

export const waveLines: StyleEffect = style({
  id: 'wave-lines',
  label: 'Wave lines',
  params: [
    columnsParam(64),
    ratioParam('height', 'Wave height', 0.85, 0.2, 1),
    ratioParam('weight', 'Line weight', 1, 0.5, 1.8),
    invertParam,
  ],
  planes: 2,
  // A row is one line, sampled finely along it.
  grid: ({ columns }, aspect) => ({
    columns: (columns as number) * fine,
    rows: Math.max(1, Math.round((columns as number) * aspect)),
  }),
  // The second plane holds how far along its wave a line is, which advances faster where the tone
  // is stronger: whole waves in one channel, the rest in the other.
  cells: ({ columns, rows, painter, params, sample }) => {
    const grid = createCellGrid(columns, rows, [], 2)
    let phase = 0
    let row = -1
    let last = 0
    const marked = noMarks(columns * rows)
    eachTone(
      sample(columns, rows, true),
      painter,
      ({ cell, column, row: at, color, alpha, coverage, strength }) => {
        marked[cell] = strength
        if (at !== row || column !== last + 1) phase = 0
        row = at
        last = column
        phase += (0.12 + 0.5 * strength ** 1.5) / fine
        const turns = phase % 256
        const paint = painter.paint(color, coverage, (0.6 + 0.4 * strength) * coverage, 0.1)
        setCell(grid, cell, level(strength), alpha, paint, [Math.floor(turns), Math.floor((turns % 1) * 256), 0])
      },
      params.invert === true,
    )
    grid.marks = { strength: marked }
    return grid
  },
  // A still line in light tones swings wider and faster as the tone deepens.
  shader: `
uniform float u_height;
uniform float u_weight;

float phaseOf(ivec2 cell) {
  vec3 value = cellColor(cell, 1) * 255.0;
  return value.r + value.g / 256.0;
}
/** Where a line runs at a position along it. */
float wave(float x, int row) {
  vec2 size = cellSize();
  float at = x / size.x - 0.5;
  int left = clamp(int(floor(at)), 0, u_grid.x - 1);
  int right = min(left + 1, u_grid.x - 1);
  ivec2 a = ivec2(left, row);
  ivec2 b = ivec2(right, row);
  float inA = cellCoverage(a) > 0.0 ? strengthOf(a) : 0.0;
  float inB = cellCoverage(b) > 0.0 ? strengthOf(b) : 0.0;
  float part = clamp(at - float(left), 0.0, 1.0);
  float ahead = mod(phaseOf(b) - phaseOf(a) + 128.0, 256.0) - 128.0;
  if (cellCoverage(a) == 0.0 || cellCoverage(b) == 0.0) ahead = 0.0;
  float phase = (cellCoverage(a) > 0.0 ? phaseOf(a) : phaseOf(b)) + ahead * part;
  float swing = smoothstep(0.2, 0.9, mix(inA, inB, part)) * u_height * 0.4 * size.y;
  return (float(row) + 0.5) * size.y + sin(phase * 6.2831853) * swing;
}
vec4 effect(vec2 position) {
  vec2 size = cellSize();
  int home = int(floor(position.y / size.y));
  float pitch = size.y;
  float step_ = max(0.75, pitch / 20.0);
  vec4 layer = vec4(0.0);
  for (int row = home - 1; row <= home + 1; row++) {
    if (row < 0 || row >= u_grid.y) continue;
    ivec2 cell = ivec2(cellAt(position).x, row);
    if (cellCoverage(cell) == 0.0) continue;
    float width = max(0.8, pitch * (0.02 + 0.44 * strengthOf(cell) * strengthOf(cell)) * u_weight);
    float away = pitch * 2.0;
    vec2 from = vec2(position.x - 5.0 * step_, wave(position.x - 5.0 * step_, row));
    for (int i = -4; i <= 5; i++) {
      vec2 to = vec2(position.x + float(i) * step_, wave(position.x + float(i) * step_, row));
      vec2 along = to - from;
      float t = clamp(dot(position - from, along) / dot(along, along), 0.0, 1.0);
      away = min(away, distance(position, from + along * t));
      from = to;
    }
    layer = over(layer, cellColor(cell, 0), clamp(width * 0.5 - away + 0.5, 0.0, 1.0));
  }
  return layer;
}`,
})
