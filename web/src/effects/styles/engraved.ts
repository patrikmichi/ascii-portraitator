import { createCellGrid, eachTone, noMarks, setCell, type StyleEffect } from '../../engine'
import { columnsParam, invertParam, level, ratioParam, squareGrid, style } from './common'

/** Averages each value with the ones up to `radius` away, among the covered ones. */
function smoothed(values: Float64Array, weights: Float64Array, columns: number, radius: number): Float64Array {
  const rows = values.length / columns
  let value = values.map((each, i) => each * weights[i]!)
  let weight = new Float64Array(weights)
  for (const [dx, dy] of [
    [1, 0],
    [0, 1],
  ] as const) {
    const nextValue = new Float64Array(values.length)
    const nextWeight = new Float64Array(values.length)
    for (let cell = 0; cell < values.length; cell++) {
      for (let d = -radius; d <= radius; d++) {
        const x = Math.max(0, Math.min(columns - 1, (cell % columns) + d * dx))
        const y = Math.max(0, Math.min(rows - 1, Math.floor(cell / columns) + d * dy))
        const share = radius + 1 - Math.abs(d)
        nextValue[cell] = nextValue[cell]! + value[y * columns + x]! * share
        nextWeight[cell] = nextWeight[cell]! + weight[y * columns + x]! * share
      }
    }
    value = nextValue
    weight = nextWeight
  }
  return value.map((each, i) => (weight[i]! > 0 ? each / weight[i]! : 0.5))
}

export const engraved: StyleEffect = style({
  id: 'engraved',
  label: 'Engraved lines',
  params: [
    columnsParam(120),
    ratioParam('weight', 'Line weight', 1, 0.4, 1.6),
    ratioParam('bend', 'Bend', 0.6, 0, 1),
    invertParam,
  ],
  // A row is one line.
  planes: 2,
  grid: ({ columns }, aspect) => squareGrid(columns as number, aspect, 0.75),
  // The second plane holds how far the line is raised, from the broad forms of the photo.
  cells: ({ columns, rows, painter, params, sample }) => {
    const grid = createCellGrid(columns, rows, [], 2)
    const values = new Float64Array(columns * rows)
    const weights = new Float64Array(columns * rows)
    const marks: { cell: number; alpha: number; strength: number; color: ReturnType<typeof painter.paint> }[] = []
    const marked = noMarks(columns * rows)
    eachTone(
      sample(columns, rows, true),
      painter,
      ({ cell, color, alpha, coverage, strength }) => {
        values[cell] = strength
        marked[cell] = strength
        weights[cell] = coverage
        marks.push({ cell, alpha, strength, color: painter.paint(color, coverage, 0.75 + 0.25 * strength, 0.1) })
      },
      params.invert === true,
    )
    const forms = smoothed(values, weights, columns, Math.max(1, Math.round(columns / 24)))
    for (const { cell, alpha, strength, color } of marks) {
      setCell(grid, cell, level(strength), alpha, color, [level(forms[cell]!), 0, 0])
    }
    grid.marks = { strength: marked }
    return grid
  },
  // Each row is a line that swells with the tone and rises with the form, both
  // interpolated between cells.
  shader: `
uniform float u_weight;
uniform float u_bend;

vec4 effect(vec2 position) {
  vec2 size = cellSize();
  float x = position.x / size.x - 0.5;
  int left = int(floor(x));
  float along = x - float(left);
  int home = int(floor(position.y / size.y));
  vec4 layer = vec4(0.0);
  for (int row = home - 3; row <= home + 3; row++) {
    if (row < 0 || row >= u_grid.y) continue;
    ivec2 a = ivec2(clamp(left, 0, u_grid.x - 1), row);
    ivec2 b = ivec2(clamp(left + 1, 0, u_grid.x - 1), row);
    float inA = cellCoverage(a);
    float inB = cellCoverage(b);
    float covered = mix(inA, inB, along);
    // The line is shaped by both cells and drawn where the nearer one is kept.
    if (covered <= 0.0 || leftOut(along < 0.5 ? a : b)) continue;
    // An empty cell has no tone or height of its own.
    float t = inB == 0.0 ? 0.0 : inA == 0.0 ? 1.0 : along;
    float raised = mix(cellColor(a, 1).r, cellColor(b, 1).r, t);
    float strength = mix(strengthOf(a), strengthOf(b), t);
    float middle = (float(row) + 0.5) * size.y - (raised - 0.45) * u_bend * 5.0 * size.y;
    float thickness = min(0.86, (0.06 + 0.78 * strength) * u_weight) * size.y * smoothstep(0.0, 0.6, covered);
    float ink = clamp(thickness * 0.5 + 0.5 - abs(position.y - middle), 0.0, min(1.0, thickness));
    layer = over(layer, cellColor(t < 0.5 ? a : b, 0), ink);
  }
  return layer;
}`,
})
