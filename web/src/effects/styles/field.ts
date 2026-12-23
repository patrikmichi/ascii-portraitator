import {
  clamp,
  createCellGrid,
  eachTone,
  luma,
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
}

/** Weighted average over a square of `radius` cells around, twice, which is close to a bell. */
export function blurred(values: Float32Array, cover: Uint8Array, columns: number, radius: number): Float32Array {
  const rows = values.length / columns
  let value = new Float32Array(values.length)
  let weight = new Float32Array(values.length)
  let total = 0
  let weighted = 0
  for (let i = 0; i < values.length; i++) {
    weight[i] = cover[i]! / 255
    value[i] = values[i]! * weight[i]!
    total += weight[i]!
    weighted += value[i]!
  }
  const slide = (from: Float32Array, length: number, lines: number, step: number, next: number) => {
    const out = new Float32Array(from.length)
    const reach = Math.min(radius, length)
    for (let line = 0; line < lines; line++) {
      let sum = 0
      const at = (i: number) => from[line * next + Math.max(0, Math.min(length - 1, i)) * step]!
      for (let i = -reach; i <= reach; i++) sum += at(i)
      for (let i = 0; i < length; i++) {
        out[line * next + i * step] = sum / (2 * reach + 1)
        sum += at(i + reach + 1) - at(i - reach)
      }
    }
    return out
  }
  for (let pass = 0; pass < 2; pass++) {
    value = slide(slide(value, columns, rows, 1, columns), rows, columns, columns, 1)
    weight = slide(slide(weight, columns, rows, 1, columns), rows, columns, columns, 1)
  }
  const mean = total > 0 ? weighted / total : 0.5
  return value.map((each, i) => (weight[i]! > 1e-4 ? each / weight[i]! : mean))
}

/** One channel of interleaved colors. */
const channel = (colors: Float32Array, c: number) => Float32Array.from({ length: colors.length / 3 }, (_, i) => colors[i * 3 + c]!)

export function blurredColor(colors: Float32Array, cover: Uint8Array, columns: number, radius: number): Float32Array {
  const out = new Float32Array(colors.length)
  for (let c = 0; c < 3; c++) blurred(channel(colors, c), cover, columns, radius).forEach((v, i) => (out[i * 3 + c] = v))
  return out
}

/** The color the photo has in this recipe, whole: cells the subject only partly covers are not faded. */
export const toned = (painter: Painter, color: Rgb, strength: number): Rgb => painter.paint(color, 1, strength)

/**
 * The light and dark end of the recipe's palette, for styles that lay their own sheet. The photo
 * color modes give cells their own colors and have none.
 */
export function paletteEnds(painter: Painter): { light: Rgb; dark: Rgb } | undefined {
  // Only the photo color modes tint.
  const [low, tinted] = [painter.paint([0, 0, 0], 1, 0, -1), painter.paint([0, 0, 0], 1, 0, 1)]
  if (String(low) !== String(tinted)) return undefined
  const top = painter.paint([0, 0, 0], 1, 1)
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
  eachTone(
    sample(columns, rows),
    painter,
    ({ cell, color: photo, alpha, strength, coverage }) => {
      cover[cell] = alpha
      tone[cell] = clamp(strength / coverage)
      color.set(toned(painter, photo, tone[cell]!), cell * 3)
    },
    params.invert === true,
  )
  const spread = Math.max(2, Math.round(columns / 64))
  const toneAround = blurred(tone, cover, columns, spread)
  const colorAround = blurredColor(color, cover, columns, spread)
  for (let i = 0; i < count; i++) {
    if (cover[i]) continue
    tone[i] = toneAround[i]!
    color.set(colorAround.subarray(i * 3, i * 3 + 3), i * 3)
  }
  const light = Float32Array.from({ length: count }, (_, i) =>
    luma([color[i * 3]!, color[i * 3 + 1]!, color[i * 3 + 2]!]),
  )
  return { columns, rows, tone, color, light, cover }
}

export const colorAt = (colors: Float32Array, cell: number): Rgb => [
  Math.round(colors[cell * 3]!),
  Math.round(colors[cell * 3 + 1]!),
  Math.round(colors[cell * 3 + 2]!),
]

/** Cells that hold tone and color, and in the further planes what `extra` returns. */
export function plateCells(
  { columns, rows, cover }: Plate,
  tone: Float32Array,
  color: Float32Array,
  ...extra: ((cell: number) => Rgb)[]
): CellGrid {
  const grid = createCellGrid(columns, rows, [], 1 + extra.length)
  for (let cell = 0; cell < columns * rows; cell++) {
    const planes = extra.map((each) => each(cell))
    setCell(grid, cell, level(clamp(tone[cell]!)), cover[cell]!, colorAt(color, cell), ...planes)
  }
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
  for (let cell = 0; cell < light.length; cell++) {
    const x = across[cell]! + Math.cos(2 * rest) * lean
    const y = down[cell]! + Math.sin(2 * rest) * lean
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
  return near.map((each, i) => clamp((around[i]! - each - 0.012) * 14))
}

/** Declarations for reading the cells between their middles. */
export const fields = `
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
