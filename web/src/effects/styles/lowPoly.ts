import { createCellGrid, hash, highest, setCell, type Rgb, type StyleEffect } from '../../engine'
import { columnsParam, invertParam, level, ratioParam, squareGrid, style, uncut } from './common'
import { colorAt, fields, gradient, plate, samplesAcross, type Plate } from './field'

/** Samples across a facet, at most. */
const finest = 8

type Point = readonly [number, number]

/** The mean color of the samples inside a triangle, and how far they are from it. */
function inside(sheet: Plate, [a, b, c]: readonly [Point, Point, Point]): [color: Rgb, spread: number] {
  const { columns, rows, color, light, cover } = sheet
  // Which side of each edge a point is on, from the edge's direction.
  const [abx, aby, bcx, bcy, cax, cay] = [b[0] - a[0], b[1] - a[1], c[0] - b[0], c[1] - b[1], a[0] - c[0], a[1] - c[1]]
  let red = 0
  let green = 0
  let blue = 0
  let total = 0
  let lights = 0
  let squares = 0
  const clampTo = (value: number, most: number) => Math.max(0, Math.min(most - 1, Math.floor(value)))
  const bottom = clampTo(Math.max(a[1], b[1], c[1]), rows)
  const left = clampTo(Math.min(a[0], b[0], c[0]), columns)
  const right = clampTo(Math.max(a[0], b[0], c[0]), columns)
  for (let row = clampTo(Math.min(a[1], b[1], c[1]), rows); row <= bottom; row++) {
    const y = row + 0.5
    const ab = abx * (y - a[1])
    const bc = bcx * (y - b[1])
    const ca = cax * (y - c[1])
    for (let col = left; col <= right; col++) {
      const x = col + 0.5
      const u = ab - aby * (x - a[0])
      const v = bc - bcy * (x - b[0])
      const w = ca - cay * (x - c[0])
      if ((u < 0 || v < 0 || w < 0) && (u > 0 || v > 0 || w > 0)) continue
      const cell = row * columns + col
      if (!cover[cell]) continue
      red += color[cell * 3]!
      green += color[cell * 3 + 1]!
      blue += color[cell * 3 + 2]!
      total++
      lights += light[cell]!
      squares += light[cell]! ** 2
    }
  }
  if (!total) {
    const middle = clampTo((a[1] + b[1] + c[1]) / 3, rows) * columns + clampTo((a[0] + b[0] + c[0]) / 3, columns)
    return [colorAt(color, middle), 0]
  }
  const mean: Rgb = [Math.round(red / total), Math.round(green / total), Math.round(blue / total)]
  return [mean, squares - lights ** 2 / total]
}

export const lowPoly: StyleEffect = style({
  id: 'low-poly',
  label: 'Low poly',
  solid: true,
  params: [columnsParam(36), ratioParam('irregularity', 'Irregularity', 0.7, 0, 1), ratioParam('relief', 'Facet light', 0.5, 0, 1), invertParam],
  planes: 3,
  grid: ({ columns }, aspect) => squareGrid(columns as number, aspect),
  // Each cell holds the corner at its top left, moved onto the nearest edge of the photo, and
  // the colors of the two triangles of the four-cornered facet that starts there.
  cells: (context) => {
    const { columns, rows, seed, params, sample } = context
    const fine = samplesAcross(columns, rows, finest)
    // How far a corner looks for an edge, in samples.
    const look = Math.round((fine * 3) / 8)
    const sheet = plate({
      ...context,
      painter: uncut(context.painter),
      columns: columns * fine,
      rows: rows * fine,
      sample: () => sample(columns * fine, rows * fine),
    })
    const free = params.irregularity as number
    const corner = (column: number, row: number): Point => {
      if (column <= 0 || row <= 0 || column >= columns || row >= rows) {
        return [Math.max(0, Math.min(columns, column)) * fine, Math.max(0, Math.min(rows, row)) * fine]
      }
      let best: Point = [column * fine, row * fine]
      let steepest = 0.035
      for (let dy = -look; dy <= look; dy++) {
        for (let dx = -look; dx <= look; dx++) {
          const x = column * fine + dx
          const y = row * fine + dy
          const steep = Math.hypot(...gradient(sheet.light, sheet.columns, y * sheet.columns + x))
          if (steep > steepest) [steepest, best] = [steep, [x, y]]
        }
      }
      const loose = (axis: number) => (hash(seed + axis, column, row) - 0.5) * fine * 0.7
      const snapped = steepest > 0.035
      return [
        column * fine + (snapped ? best[0] - column * fine : loose(1)) * free,
        row * fine + (snapped ? best[1] - row * fine : loose(2)) * free,
      ]
    }
    // How much mark each facet of the lattice asks for, which says which of them coverage keeps.
    const asked = Float64Array.from({ length: columns * rows }, (_, facet) => {
      const column = facet % columns
      const row = (facet - column) / columns
      let sum = 0
      let shown = 0
      for (let dy = 0; dy < fine; dy++) {
        for (let dx = 0; dx < fine; dx++) {
          const at = (row * fine + dy) * sheet.columns + column * fine + dx
          if (!sheet.cover[at]) continue
          sum += sheet.tone[at]!
          shown++
        }
      }
      return shown ? sum / shown : NaN
    })
    const kept = highest(asked, columns, context.painter.intensity?.coverage ?? 1)
    const grid = createCellGrid(columns, rows, [], 3)
    for (let row = 0; row < rows; row++) {
      for (let column = 0; column < columns; column++) {
        const [a, b, c, d] = [corner(column, row), corner(column + 1, row), corner(column + 1, row + 1), corner(column, row + 1)]
        // Split along the diagonal that leaves the two halves most even.
        const falling = [inside(sheet, [a, b, c]), inside(sheet, [a, c, d])] as const
        const rising = [inside(sheet, [a, b, d]), inside(sheet, [b, c, d])] as const
        const turned = rising[0][1] + rising[1][1] < falling[0][1] + falling[1][1]
        const [first, second] = turned ? rising : falling
        let covered = 0
        for (let dy = 0; dy < fine; dy++) {
          for (let dx = 0; dx < fine; dx++) covered = Math.max(covered, sheet.cover[(row * fine + dy) * sheet.columns + column * fine + dx]!)
        }
        const moved = (offset: number) => Math.round(128 + (offset / fine) * 200)
        const facet = row * columns + column
        setCell(grid, facet, level(turned ? 1 : 0), kept[facet] ? covered : 0, first[0], second[0], [
          moved(a[0] - column * fine),
          moved(a[1] - row * fine),
          0,
        ])
      }
    }
    return grid
  },
  shader: `${fields}
uniform float u_relief;

vec2 cornerAt(ivec2 at) {
  if (at.x >= u_grid.x || at.y >= u_grid.y) return vec2(at) * cellSize();
  return (vec2(at) + (cellColor(at, 2).rg * 255.0 - 128.0) / 200.0) * cellSize();
}
/** How far outside a triangle a point is, below 0 inside it. */
float outside(vec2 p, vec2 a, vec2 b, vec2 c) {
  return max(edge(p, a, b), max(edge(p, b, c), edge(p, c, a)));
}
vec4 effect(vec2 position) {
  float alpha = subjectAt(position);
  if (alpha == 0.0) return vec4(0.0);
  ivec2 home = cellAt(position);
  vec2 best = vec2(1e9);
  // Each with whether its facet is drawn.
  vec4 start = vec4(cellColor(home, 0), leftOut(home) ? 0.0 : 1.0);
  vec4 colors[2] = vec4[](start, start);
  for (int dy = -1; dy <= 1; dy++) {
    for (int dx = -1; dx <= 1; dx++) {
      ivec2 cell = home + ivec2(dx, dy);
      if (!inGrid(cell)) continue;
      vec2 a = cornerAt(cell);
      vec2 b = cornerAt(cell + ivec2(1, 0));
      vec2 c = cornerAt(cell + ivec2(1, 1));
      vec2 d = cornerAt(cell + ivec2(0, 1));
      bool turned = cellIndex(cell) != 0u;
      for (int half_ = 0; half_ < 2; half_++) {
        vec2 p = half_ == 0 ? a : turned ? b : a;
        vec2 q = half_ == 0 ? b : c;
        vec2 r = half_ == 0 ? (turned ? d : c) : d;
        float away = outside(position, p, q, r);
        if (away >= best.y) continue;
        // Each facet faces its own way, lit from the upper left.
        float facing = hash(cell + ivec2(half_ * 2000, 0)) - 0.5;
        float across = dot(position - (p + q + r) / 3.0, vec2(0.6, 0.8)) / cellSize().x;
        vec3 lit = cellColor(cell, half_) * (1.0 + u_relief * (facing * 0.22 - across * 0.14));
        vec4 color = vec4(lit, leftOut(cell) ? 0.0 : 1.0);
        if (away < best.x) {
          best = vec2(away, best.x);
          colors = vec4[](color, colors[0]);
        } else {
          best.y = away;
          colors[1] = color;
        }
      }
    }
  }
  vec4 drawn = clamp(mix(colors[1], colors[0], clamp(0.5 - best.x, 0.0, 1.0)), 0.0, 1.0);
  return vec4(drawn.rgb, alpha * drawn.a);
}`,
})
