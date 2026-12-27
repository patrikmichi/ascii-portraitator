import { createCellGrid, hash, setCell, type Rgb, type StyleEffect } from '../../engine'
import { columnsParam, invertParam, ratioParam, style } from './common'
import { blurred, colorAt, fineGrid, plate, steepness, type Plate } from './field'

/** Cells across the width that a circle of medium size takes. */
const fine = 6

interface Circle {
  x: number
  y: number
  radius: number
}

/** Whether `Math.hypot(dx, dy) >= reach`, which is only computed where the two nearly meet. */
function apart(dx: number, dy: number, reach: number): boolean {
  const squared = dx * dx + dy * dy
  const bound = reach * reach
  if (squared > bound * 1.000001) return true
  if (squared < bound * 0.999999) return false
  return Math.hypot(dx, dy) >= reach
}

/** Room for the index of a spot below its order. */
const indices = 2 ** 24

/**
 * Circles that do not overlap, the largest first, which leaves small ones for the gaps and for
 * the places where the photo has detail.
 */
function pack(sheet: Plate, seed: number, largest: number): Circle[] {
  const { columns, rows, light, cover } = sheet
  const detail = blurred(steepness(light, columns), cover, columns, fine / 2)
  const orders: number[] = []
  const xs: number[] = []
  const ys: number[] = []
  for (let y = 0; y < rows; y += 2) {
    for (let x = 0; x < columns; x += 2) {
      if (!cover[y * columns + x]) continue
      // The order is a number of 24 bits, so it and the index make one exact number to sort by.
      orders.push(hash(seed, x, y) * 16777216 * indices + xs.length)
      xs.push(x + 2 * hash(seed, y, x))
      ys.push(y + 2 * hash(seed, x + 7, y))
    }
  }
  const spots = Float64Array.from(orders).sort()
  const bin = largest * 2
  const across = Math.ceil(columns / bin) + 2
  const bins: Circle[][] = Array.from({ length: across * (Math.ceil(rows / bin) + 2) }, () => [])
  const circles: Circle[] = []
  const smallest = Math.max(1.2, largest * 0.14)
  /** Spots so far inside a circle that not even the smallest one fits. */
  const taken = new Uint8Array(spots.length)
  /** The largest radius that the detail at each spot allows. */
  const allowed = Float64Array.from(xs, (x, i) => {
    const cell = Math.min(rows - 1, Math.floor(ys[i]!)) * columns + Math.min(columns - 1, Math.floor(x))
    return largest / (1 + detail[cell]! * 45)
  })
  const isFree = (i: number, radius: number): boolean => {
    const x = xs[i]!
    const y = ys[i]!
    const column = Math.floor(x / bin) + 1
    const row = Math.floor(y / bin) + 1
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        for (const c of bins[(row + dy) * across + column + dx]!) {
          if (apart(c.x - x, c.y - y, c.radius + radius)) continue
          if (!apart(c.x - x, c.y - y, c.radius + smallest)) taken[i] = 1
          return false
        }
      }
    }
    return true
  }
  for (let radius = largest; radius >= smallest; radius *= 0.8) {
    for (let n = 0; n < spots.length; n++) {
      const i = spots[n]! % indices
      if (taken[i] || (radius > smallest * 1.3 && radius > allowed[i]!) || !isFree(i, radius)) continue
      const circle = { x: xs[i]!, y: ys[i]!, radius }
      bins[(Math.floor(circle.y / bin) + 1) * across + Math.floor(circle.x / bin) + 1]!.push(circle)
      circles.push(circle)
    }
  }
  return circles
}

export const circlePacking: StyleEffect = style({
  id: 'circle-packing',
  label: 'Circle packing',
  solid: true,
  params: [columnsParam(62), ratioParam('gap', 'Gap', 0.08, 0, 0.3), ratioParam('dome', 'Disc shading', 1, 0, 3), invertParam],
  planes: 3,
  grid: ({ columns }, aspect) => fineGrid(columns as number, aspect, fine),
  // Each cell holds the circle nearest to it: its color, then where its middle is from the cell
  // and its radius, in sixteenths of a cell, two channels each. From the cell, the numbers stay
  // small however tall the grid is.
  cells: (context) => {
    const sheet = plate(context)
    const { columns, rows } = sheet
    const circles = pack(sheet, context.seed, fine * 1.7)
    // How much of the subject each disc covers, in cells.
    const covered = new Float64Array(circles.length)
    const colors: Rgb[] = circles.map(({ x, y, radius }, id) => {
      const sum = [0, 0, 0]
      let total = 0
      for (let row = Math.max(0, Math.floor(y - radius)); row < Math.min(rows, y + radius); row++) {
        for (let col = Math.max(0, Math.floor(x - radius)); col < Math.min(columns, x + radius); col++) {
          const [dx, dy] = [col + 0.5 - x, row + 0.5 - y]
          if (dx * dx + dy * dy > radius * radius && Math.hypot(dx, dy) > radius) continue
          for (let c = 0; c < 3; c++) sum[c]! += sheet.color[(row * columns + col) * 3 + c]!
          total++
          covered[id]! += sheet.cover[row * columns + col]! / 255
        }
      }
      const middle = Math.min(rows - 1, Math.floor(y)) * columns + Math.min(columns - 1, Math.floor(x))
      return total ? (sum.map((each) => Math.round(each / total)) as [number, number, number]) : colorAt(sheet.color, middle)
    })
    const near = new Float32Array(columns * rows).fill(Infinity)
    const own = new Int32Array(columns * rows).fill(-1)
    circles.forEach(({ x, y, radius }, id) => {
      const out = radius + 2
      for (let row = Math.max(0, Math.floor(y - out)); row < Math.min(rows, y + out); row++) {
        for (let col = Math.max(0, Math.floor(x - out)); col < Math.min(columns, x + out); col++) {
          const dx = col + 0.5 - x
          const dy = row + 0.5 - y
          const cell = row * columns + col
          // Cells clearly farther than the circle they have need no exact distance.
          const reach = near[cell]! + radius
          if (reach < 0 || dx * dx + dy * dy > reach * reach * 1.000001) continue
          const distance = Math.hypot(dx, dy) - radius
          if (distance < near[cell]!) [near[cell], own[cell]] = [distance, id]
        }
      }
    })
    const grid = createCellGrid(columns, rows, [], 3)
    for (let cell = 0; cell < columns * rows; cell++) {
      const id = own[cell]!
      if (id < 0) continue
      const { x, y, radius } = circles[id]!
      const column = cell % columns
      const row = (cell - column) / columns
      const [cx, cy] = [x - column, y - row].map((value) => Math.round(value * 16) + 32768)
      const r = Math.round(radius * 16)
      setCell(grid, cell, 0, 255, colors[id]!, [cx! >> 8, cx! & 255, cy! >> 8], [cy! & 255, r! >> 8, r! & 255])
    }
    // A circle is one mark, as strong as the cell under its middle. A middle just outside the
    // subject has the tone of the cells around.
    const strength = Float64Array.from(circles, ({ x, y }, id) => {
      // A disc beside the subject shows nothing of itself.
      if (!covered[id]) return NaN
      const middle = Math.min(rows - 1, Math.floor(y)) * columns + Math.min(columns - 1, Math.floor(x))
      return Number.isNaN(sheet.strength[middle]!) ? sheet.tone[middle]! : sheet.strength[middle]!
    })
    grid.marks = { of: own, strength, weight: covered }
    return grid
  },
  shader: `
uniform float u_gap;
uniform float u_dome;

vec4 effect(vec2 position) {
  float alpha = subjectAt(position);
  if (alpha == 0.0) return vec4(0.0);
  float unit = cellSize().x;
  ivec2 home = cellAt(position);
  vec4 layer = vec4(0.0);
  for (int dy = -1; dy <= 1; dy++) {
    for (int dx = -1; dx <= 1; dx++) {
      ivec2 cell = home + ivec2(dx, dy);
      if (!inGrid(cell) || !drawn(cell)) continue;
      ivec3 a = ivec3(cellColor(cell, 1) * 255.0 + 0.5);
      ivec3 b = ivec3(cellColor(cell, 2) * 255.0 + 0.5);
      vec2 middle = (vec2(cell) + (vec2(a.r * 256 + a.g, a.b * 256 + b.r) - 32768.0) / 16.0) * unit;
      float radius = float(b.g * 256 + b.b) / 16.0 * unit * (1.0 - u_gap);
      float ink = disc(position, middle, radius);
      if (ink <= layer.a) continue;
      // Each disc is a little domed, lit from the upper left.
      float light = dot(position - middle, vec2(-0.6, -0.8)) / max(radius, 1.0);
      layer = vec4(clamp(cellColor(cell, 0) * (1.0 + 0.16 * u_dome * light), 0.0, 1.0), ink);
    }
  }
  return vec4(layer.rgb, layer.a * alpha);
}`,
})
