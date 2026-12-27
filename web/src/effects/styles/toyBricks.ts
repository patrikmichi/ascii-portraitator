import { createCellGrid, eachTone, hash, setCell, type Rgb, type StyleEffect } from '../../engine'
import { columnsParam, invertParam, ratioParam, squareGrid, style } from './common'
import { stocked } from './craft'

export const toyBricks: StyleEffect = style({
  id: 'toy-bricks',
  label: 'Toy bricks',
  solid: true,
  params: [columnsParam(58), ratioParam('relief', 'Relief', 0.7, 0, 1), ratioParam('stud', 'Stud size', 1, 0.5, 1.4), invertParam],
  grid: ({ columns }, aspect) => squareGrid(columns as number, aspect),
  // Neighbors in a row with one color make up a brick of up to four studs: bit 1 of the index
  // joins a stud to the one before, bit 2 to the one after.
  cells: ({ columns, rows, seed, painter, params, sample }) => {
    const grid = createCellGrid(columns, rows)
    let before: { cell: number; color: string; long: number } | undefined
    // Each brick is a mark, as strong as its studs are on average.
    const of = new Int32Array(columns * rows).fill(-1)
    const bricks: { sum: number; studs: number }[] = []
    eachTone(
      sample(columns, rows, true),
      painter,
      ({ cell, column, row, color, alpha, coverage, strength }) => {
        const paint: Rgb = stocked(painter, color, strength, coverage)
        const joins =
          column > 0 && before?.cell === cell - 1 && before.color === String(paint) && before.long < 4 && hash(seed, column, row) < 0.75
        if (joins) grid.index[cell - 1]! |= 2
        setCell(grid, cell, joins ? 1 : 0, alpha, paint)
        if (!joins) bricks.push({ sum: 0, studs: 0 })
        const brick = bricks.at(-1)!
        brick.sum += strength
        brick.studs++
        of[cell] = bricks.length - 1
        before = { cell, color: String(paint), long: joins ? before!.long + 1 : 1 }
      },
      params.invert === true,
    )
    grid.marks = { of, strength: Float64Array.from(bricks, ({ sum, studs }) => sum / studs) }
    return grid
  },
  // Seams around each brick, and round studs that cast a shadow to the lower right.
  shader: `
uniform float u_relief;
uniform float u_stud;

/** How much of the shadow of a stud falls on a point, from the top left of its cell. */
float castOn(vec2 point) {
  vec2 size = cellSize();
  float radius = size.x * 0.31 * u_stud;
  return clamp(radius - distance(point, size * 0.5 + size.x * 0.1) + size.x * 0.06, 0.0, size.x * 0.12) / (size.x * 0.12);
}
vec4 effect(vec2 position) {
  ivec2 cell = cellAt(position);
  if (cellCoverage(cell) == 0.0) return vec4(0.0);
  vec2 size = cellSize();
  vec2 q = position - vec2(cell) * size;
  uint joined = cellIndex(cell);
  float left = (joined & 1u) == 0u ? q.x : size.x;
  float right = (joined & 2u) == 0u ? size.x - q.x : size.x;
  float bevel = max(1.0, size.x * 0.09);
  float lit = clamp(1.0 - min(left, q.y) / bevel, 0.0, 1.0);
  float shaded = clamp(1.0 - min(right, size.y - q.y) / bevel, 0.0, 1.0);
  float shade = 1.0 + u_relief * (0.3 * lit - 0.4 * shaded);
  vec2 middle = size * 0.5;
  float radius = size.x * 0.31 * u_stud;
  float cast_ = castOn(q);
  // A large stud's shadow reaches on along the brick, into the next of its cells.
  if ((joined & 1u) != 0u) cast_ = max(cast_, castOn(q + vec2(size.x, 0.0)));
  shade *= 1.0 - 0.42 * u_relief * cast_;
  float stud = disc(q, middle, radius);
  float rim = smoothstep(radius * 0.55, radius, distance(q, middle));
  float facing = dot(normalize(q - middle + 0.001), vec2(-0.6, -0.8));
  shade = mix(shade, 1.0 + u_relief * (0.07 + 0.5 * rim * facing), stud);
  vec3 color = cellColor(cell, 0);
  color = shade > 1.0 ? mix(color, vec3(1.0), (shade - 1.0) * 0.9) : color * shade;
  return vec4(color, 1.0);
}`,
})
