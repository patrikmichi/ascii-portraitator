import {
  clamp,
  createCellGrid,
  eachTone,
  noMarks,
  lumaOf,
  setCell,
  type CellContext,
  type CellGrid,
  type Painter,
  type Rgb,
} from '../../engine'
import { noise } from '../post/glsl'
import { level } from './common'

// Styles drawn freely over the image, instead of mark by mark, read the grid as smooth fields
// of tone, color and direction.

/** More samples of the photo than this cost more memory than they add detail. */
const mostSamples = 4_000_000

/** Samples across a mark of a grid: `most`, or fewer where all of them together would be too many. */
export const samplesAcross = (columns: number, rows: number, most: number): number =>
  Math.max(1, Math.min(most, Math.floor(Math.sqrt(mostSamples / (columns * rows)))))

/** A grid several times finer than the style's marks, but no larger than it needs to be. */
export function fineGrid(columns: number, aspect: number, perColumn: number, most = 960) {
  const across = Math.max(1, Math.min(most, Math.round(columns * perColumn)))
  return { columns: across, rows: Math.max(1, Math.round(across * aspect)) }
}

export interface Plate {
  columns: number
  rows: number
  /** How much mark each cell gets, 0 to 1. */
  tone: Float32Array
  /** The photo in the recipe's colors: its own, the detected ones, or a map onto the palette. */
  color: Float32Array
  /** How light that color is, 0 to 1. */
  light: Float32Array
  /** Alpha of the subject, 0 to 255. */
  cover: Uint8Array
  /** The strength of each cell's mark, NaN outside the subject. */
  strength: Float64Array
}

/**
 * A box average of `radius` cells to each side, along the rows and then down the columns, with
 * the edge cells repeated beyond the grid. Writes the result over `values`.
 */
function box(values: Float32Array, between: Float32Array, columns: number, radius: number): void {
  const rows = values.length / columns
  let reach = Math.min(radius, columns)
  for (let row = 0; row < rows; row++) {
    const start = row * columns
    const last = start + columns - 1
    let sum = 0
    for (let i = -reach; i <= reach; i++) sum += values[Math.max(start, Math.min(last, start + i))]!
    for (let at = start; at <= last; at++) {
      between[at] = sum / (2 * reach + 1)
      sum += values[Math.min(last, at + reach + 1)]! - values[Math.max(start, at - reach)]!
    }
  }
  // All columns at once, row by row, which reads the memory in order.
  reach = Math.min(radius, rows)
  const sums = new Float64Array(columns)
  const line = (row: number) => Math.max(0, Math.min(rows - 1, row)) * columns
  for (let i = -reach; i <= reach; i++) {
    const from = line(i)
    for (let x = 0; x < columns; x++) sums[x] = sums[x]! + between[from + x]!
  }
  for (let row = 0; row < rows; row++) {
    const enters = line(row + reach + 1)
    const leaves = line(row - reach)
    for (let x = 0; x < columns; x++) {
      values[row * columns + x] = sums[x]! / (2 * reach + 1)
      sums[x] = sums[x]! + (between[enters + x]! - between[leaves + x]!)
    }
  }
}

/**
 * Blurs grids of values that share a cover, as weighted averages over a square of `radius`
 * cells around, twice, which is close to a bell.
 */
function blurring(cover: Uint8Array, columns: number, radius: number): (values: Float32Array) => Float32Array {
  const count = cover.length
  const between = new Float32Array(count)
  const weight = new Float32Array(count)
  let total = 0
  let whole = true
  for (let i = 0; i < count; i++) {
    weight[i] = cover[i]! / 255
    total += weight[i]!
    if (cover[i] !== 255) whole = false
  }
  // The blur of weights that are all 1 is all 1.
  const near = weight.slice()
  if (!whole) {
    box(near, between, columns, radius)
    box(near, between, columns, radius)
  }
  return (values) => {
    const value = new Float32Array(count)
    let weighted = 0
    for (let i = 0; i < count; i++) {
      value[i] = values[i]! * weight[i]!
      weighted += value[i]!
    }
    box(value, between, columns, radius)
    box(value, between, columns, radius)
    const mean = total > 0 ? weighted / total : 0.5
    for (let i = 0; i < count; i++) value[i] = near[i]! > 1e-4 ? value[i]! / near[i]! : mean
    return value
  }
}

export const blurred = (values: Float32Array, cover: Uint8Array, columns: number, radius: number): Float32Array =>
  blurring(cover, columns, radius)(values)

/** Blurs the three channels of interleaved colors. */
export const blurredColor = (colors: Float32Array, cover: Uint8Array, columns: number, radius: number): Float32Array =>
  eachChannel(blurring(cover, columns, radius), colors)

function eachChannel(blur: (values: Float32Array) => Float32Array, colors: Float32Array): Float32Array {
  const out = new Float32Array(colors.length)
  const channel = new Float32Array(colors.length / 3)
  for (let c = 0; c < 3; c++) {
    for (let i = 0; i < channel.length; i++) channel[i] = colors[i * 3 + c]!
    const soft = blur(channel)
    for (let i = 0; i < soft.length; i++) out[i * 3 + c] = soft[i]!
  }
  return out
}

/** The color the photo has in this recipe, whole: cells the subject only partly covers are not faded. */
export const toned = (painter: Painter, color: Rgb, strength: number): Rgb => painter.paint(color, 1, strength)

/**
 * The light and dark end of the recipe's palette, for styles that lay their own sheet. The photo
 * color modes give cells their own colors and have none.
 */
export function paletteEnds(painter: Painter): { light: Rgb; dark: Rgb } | undefined {
  if (painter.photo) return undefined
  const [low, top] = [painter.paint([0, 0, 0], 1, 0), painter.paint([0, 0, 0], 1, 1)]
  return painter.lightInk ? { light: top, dark: low } : { light: low, dark: top }
}

/**
 * The photo at the grid's size. Cells beside the subject take on their neighbors' values, so that
 * reading between cells stays true up to its edge.
 */
export function plate({ columns, rows, painter, params, sample }: CellContext): Plate {
  const count = columns * rows
  const tone = new Float32Array(count)
  const color = new Float32Array(count * 3)
  const cover = new Uint8Array(count)
  const marks = noMarks(count)
  eachTone(
    sample(columns, rows),
    painter,
    ({ cell, color: photo, alpha, strength, coverage }) => {
      cover[cell] = alpha
      marks[cell] = strength
      tone[cell] = clamp(strength / coverage)
      color.set(toned(painter, photo, tone[cell]!), cell * 3)
    },
    params.invert === true,
  )
  if (cover.includes(0)) {
    const blur = blurring(cover, columns, Math.max(2, Math.round(columns / 64)))
    const toneAround = blur(tone)
    const colorAround = eachChannel(blur, color)
    for (let i = 0; i < count; i++) {
      if (cover[i]) continue
      tone[i] = toneAround[i]!
      for (let c = i * 3; c < i * 3 + 3; c++) color[c] = colorAround[c]!
    }
  }
  const light = new Float32Array(count)
  for (let i = 0; i < count; i++) light[i] = lumaOf(color[i * 3]!, color[i * 3 + 1]!, color[i * 3 + 2]!)
  return { columns, rows, tone, color, light, cover, strength: marks }
}

export const colorAt = (colors: Float32Array, cell: number): Rgb => [
  Math.round(colors[cell * 3]!),
  Math.round(colors[cell * 3 + 1]!),
  Math.round(colors[cell * 3 + 2]!),
]

/** Cells that hold tone and color, and in the further planes what `extra` returns. */
export function plateCells(
  { columns, rows, cover, strength }: Plate,
  tone: Float32Array,
  color: Float32Array,
  ...extra: ((cell: number) => Rgb)[]
): CellGrid {
  const grid = createCellGrid(columns, rows, [], 1 + extra.length)
  const count = columns * rows
  for (let cell = 0; cell < count; cell++) {
    setCell(grid, cell, level(clamp(tone[cell]!)), cover[cell]!, colorAt(color, cell))
    for (let plane = 0; plane < extra.length; plane++) {
      grid.colors.set(extra[plane]!(cell), ((plane + 1) * count + cell) * 3)
    }
  }
  grid.marks = { strength }
  return grid
}

/** Change of the value from cell to cell, across and down. */
export function gradient(values: Float32Array, columns: number, cell: number): [number, number] {
  const rows = values.length / columns
  const column = cell % columns
  const row = (cell - column) / columns
  const at = (x: number, y: number) =>
    values[Math.max(0, Math.min(rows - 1, y)) * columns + Math.max(0, Math.min(columns - 1, x))]!
  return [(at(column + 1, row) - at(column - 1, row)) / 2, (at(column, row + 1) - at(column, row - 1)) / 2]
}

/** The size of the change of each cell. */
export function steepness(values: Float32Array, columns: number): Float32Array {
  const out = new Float32Array(values.length)
  for (let cell = 0; cell < values.length; cell++) out[cell] = Math.hypot(...gradient(values, columns, cell))
  return out
}

/**
 * The direction in which contours run around each cell, as the cosine and sine of twice its
 * angle, so that opposite directions are one and neighbors can be averaged. Flat areas lean
 * toward `rest`.
 */
export function directions(
  light: Float32Array,
  cover: Uint8Array,
  columns: number,
  radius: number,
  rest = -Math.PI / 4,
): [Float32Array, Float32Array] {
  const cos = new Float32Array(light.length)
  const sin = new Float32Array(light.length)
  for (let cell = 0; cell < light.length; cell++) {
    const [dx, dy] = gradient(light, columns, cell)
    cos[cell] = dy * dy - dx * dx
    sin[cell] = -2 * dx * dy
  }
  const lean = 2e-5
  const across = blurred(cos, cover, columns, radius)
  const down = blurred(sin, cover, columns, radius)
  const restX = Math.cos(2 * rest) * lean
  const restY = Math.sin(2 * rest) * lean
  for (let cell = 0; cell < light.length; cell++) {
    const x = across[cell]! + restX
    const y = down[cell]! + restY
    const length = Math.hypot(x, y) || 1
    across[cell] = x / length
    down[cell] = y / length
  }
  return [across, down]
}

/** A value from -1 to 1 as a color channel. */
export const signed = (value: number): number => Math.round(clamp(value * 0.5 + 0.5) * 255)

/** Lines of the photo: where it is darker than its surroundings. 0 to 1. */
export function creases(light: Float32Array, cover: Uint8Array, columns: number, radius: number): Float32Array {
  const near = blurred(light, cover, columns, Math.max(1, radius >> 1))
  const around = blurred(light, cover, columns, radius * 2)
  for (let i = 0; i < near.length; i++) near[i] = clamp((around[i]! - near[i]! - 0.012) * 14)
  return near
}

/** Declarations for reading the cells between their middles. */
export const fields = `
/** 1 where coverage keeps the marks, 0 where it left them out, with a smooth edge between. */
float keptAt(vec2 position) {
  if (u_coverage >= 1.0) return 1.0;
  vec2 at = position / cellSize() - 0.5;
  ivec2 low = ivec2(floor(at));
  vec2 part = at - vec2(low);
  // How much of the marks around is kept, between the middles of cells.
  float marks = 0.0;
  float kept = 0.0;
  for (int i = 0; i < 4; i++) {
    ivec2 step_ = ivec2(i & 1, i >> 1);
    uint state = cellKept(clamp(low + step_, ivec2(0), u_grid - 1));
    vec2 near = mix(1.0 - part, part, vec2(step_));
    if (state != 0u) marks += near.x * near.y;
    if (state == 2u) kept += near.x * near.y;
  }
  return marks > 0.0 ? clamp((kept / marks - 0.5) * max(cellSize().x, 2.0) + 0.5, 0.0, 1.0) : 0.0;
}
/** subjectAt, but nothing where coverage left the marks out. */
float drawnAt(vec2 position) { return subjectAt(position) * keptAt(position); }
ivec2 inside(ivec2 cell) { return clamp(cell, ivec2(0), u_grid - 1); }
vec4 cubic(float t) {
  float t2 = t * t, t3 = t2 * t;
  return vec4((1.0 - t) * (1.0 - t) * (1.0 - t), 3.0 * t3 - 6.0 * t2 + 4.0, -3.0 * t3 + 3.0 * t2 + 3.0 * t + 1.0, t3) / 6.0;
}
float toneAt(vec2 position) {
  vec2 at = position / cellSize() - 0.5;
  ivec2 low = ivec2(floor(at));
  vec2 part = at - vec2(low);
  float top = mix(strengthOf(inside(low)), strengthOf(inside(low + ivec2(1, 0))), part.x);
  float bottom = mix(strengthOf(inside(low + ivec2(0, 1))), strengthOf(inside(low + ivec2(1, 1))), part.x);
  return mix(top, bottom, part.y);
}
/** Tone without the creases that reading between four cells leaves. */
float smoothToneAt(vec2 position) {
  vec2 at = position / cellSize() - 0.5;
  ivec2 low = ivec2(floor(at));
  vec4 across = cubic(at.x - float(low.x));
  vec4 down = cubic(at.y - float(low.y));
  float sum = 0.0;
  for (int dy = 0; dy < 4; dy++) {
    for (int dx = 0; dx < 4; dx++) sum += strengthOf(inside(low + ivec2(dx - 1, dy - 1))) * across[dx] * down[dy];
  }
  return sum;
}
vec3 fieldAt(vec2 position, int plane) {
  vec2 at = position / cellSize() - 0.5;
  ivec2 low = ivec2(floor(at));
  vec2 part = at - vec2(low);
  vec3 top = mix(cellColor(inside(low), plane), cellColor(inside(low + ivec2(1, 0)), plane), part.x);
  vec3 bottom = mix(cellColor(inside(low + ivec2(0, 1)), plane), cellColor(inside(low + ivec2(1, 1)), plane), part.x);
  return mix(top, bottom, part.y);
}
${noise}/** The least of the subject that is a distance to the left, right, top or bottom. */
float maskAround(vec2 position, float by) {
  return min(
    min(maskAt(position + vec2(by, 0.0)), maskAt(position - vec2(by, 0.0))),
    min(maskAt(position + vec2(0.0, by)), maskAt(position - vec2(0.0, by)))
  );
}
vec3 saturated(vec3 color, float amount) {
  return clamp(mix(vec3(dot(color, vec3(0.2126, 0.7152, 0.0722))), color, amount), 0.0, 1.0);
}
`
