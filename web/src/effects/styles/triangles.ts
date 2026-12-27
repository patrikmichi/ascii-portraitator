import { createCellGrid, setCell, type Rgb, type StyleEffect } from '../../engine'
import { columnsParam, invertParam, ratioParam, style } from './common'
import { colorAt, plate } from './field'

/** A large triangle splits twice, into 16 of the smallest. */
const splits = 4
const height = Math.sqrt(3) / 2

/**
 * Rows of the lattice of smallest triangles. Each row leans half a triangle further, so its
 * cells are counted from where it enters the image, with one triangle of room on either side.
 */
const room = 2

export const triangles: StyleEffect = style({
  id: 'triangles',
  label: 'Triangles',
  solid: true,
  params: [columnsParam(24), ratioParam('detail', 'Detail', 0.5, 0, 1), ratioParam('gap', 'Gap', 0.07, 0, 0.2), invertParam],
  // Two cells, pointing down and up, for every step along a row of smallest triangles.
  grid: ({ columns }, aspect) => {
    const across = (columns as number) * splits
    return { columns: 2 * (across + room), rows: Math.max(1, Math.ceil((across * aspect) / height)) }
  },
  // Large triangles where the photo is even, smaller ones where it has detail.
  cells: (context) => {
    const { columns, rows, params, sample } = context
    const across = Math.max(1, columns / 2 - room)
    const aspect = (rows * height) / across
    const wide = Math.min(768, across * 3)
    const tall = Math.max(1, Math.round(wide * aspect))
    const sheet = plate({ ...context, columns: wide, rows: tall, sample: () => sample(wide, tall) })
    const scale = wide / across

    const count = columns * rows
    const color = new Float32Array(count * 3)
    const cover = new Uint8Array(count)
    const light = new Float32Array(count)
    const strength = new Float64Array(count)
    // Triangles of each size that a smallest one lies in.
    const groups: number[][][] = [[], [], []]
    const group = [new Map<string, number>(), new Map<string, number>()]
    for (let cell = 0; cell < count; cell++) {
      const up = cell % 2
      const j = Math.floor(cell / columns)
      const i = Math.floor((cell % columns) / 2) - Math.floor(j / 2) - 1
      const v = j + (up ? 2 : 1) / 3
      const u = i + (up ? 2 : 1) / 3
      const x = Math.max(0, Math.min(wide - 1, Math.floor((u + v / 2) * scale)))
      const y = Math.max(0, Math.min(tall - 1, Math.floor(v * height * scale)))
      const from = y * wide + x
      color.set(colorAt(sheet.color, from), cell * 3)
      cover[cell] = sheet.cover[from]!
      light[cell] = sheet.light[from]!
      strength[cell] = sheet.strength[from]!
      for (const depth of [0, 1]) {
        const size = splits >> depth
        const [a, b] = [u / size, v / size]
        const key = `${Math.floor(a)},${Math.floor(b)},${Number((((a % 1) + 1) % 1) + (((b % 1) + 1) % 1) > 1)}`
        let id = group[depth]!.get(key)
        if (id === undefined) {
          id = groups[depth]!.push([]) - 1
          group[depth]!.set(key, id)
        }
        groups[depth]![id]!.push(cell)
      }
    }

    const grid = createCellGrid(columns, rows)
    const spread = (cells: number[]) => {
      const mean = cells.reduce((sum, cell) => sum + light[cell]!, 0) / cells.length
      return Math.sqrt(cells.reduce((sum, cell) => sum + (light[cell]! - mean) ** 2, 0) / cells.length)
    }
    const even = 0.13 - 0.115 * (params.detail as number)
    const done = new Uint8Array(count)
    // Each leaf is a mark, as strong as the triangles of it in the subject are on average.
    const of = new Int32Array(count)
    const leaves: number[] = []
    const leaf = (cells: number[], depth: number) => {
      const shown = cells.filter((cell) => cover[cell])
      const used = shown.length ? shown : cells
      const mean = [0, 1, 2].map((c) => Math.round(used.reduce((sum, cell) => sum + color[cell * 3 + c]!, 0) / used.length))
      const mark = leaves.push(shown.reduce((sum, cell) => sum + strength[cell]!, 0) / (shown.length || NaN)) - 1
      for (const cell of cells) {
        done[cell] = 1
        of[cell] = mark
        setCell(grid, cell, depth, cover[cell]!, mean as unknown as Rgb)
      }
    }
    for (const depth of [0, 1]) {
      for (const cells of groups[depth]!) if (!done[cells[0]!] && spread(cells) <= even) leaf(cells, depth)
    }
    for (let cell = 0; cell < count; cell++) if (!done[cell]) leaf([cell], 2)
    grid.marks = { of, strength: Float64Array.from(leaves) }
    return grid
  },
  shader: `
uniform float u_columns;
uniform float u_gap;

vec4 effect(vec2 position) {
  float alpha = subjectAt(position);
  if (alpha == 0.0) return vec4(0.0);
  float side = u_size.x / float(u_grid.x / 2 - ${room});
  float v = position.y / (side * ${height});
  float u = position.x / side - v * 0.5;
  ivec2 whole = ivec2(floor(vec2(u, v)));
  int up = fract(u) + fract(v) > 1.0 ? 1 : 0;
  ivec2 cell = clamp(ivec2(2 * (whole.x + whole.y / 2 + 1) + up, whole.y), ivec2(0), u_grid - 1);
  if (leftOut(cell)) return vec4(0.0);
  float size = float(${splits} >> int(cellIndex(cell)));
  vec2 part = fract(vec2(u, v) / size);
  vec3 to = part.x + part.y > 1.0 ? vec3(1.0 - part, part.x + part.y - 1.0) : vec3(part, 1.0 - part.x - part.y);
  float away = min(to.x, min(to.y, to.z)) * size * side * ${height};
  float ink = clamp(away - u_gap * side * 0.2 + 0.5, 0.0, 1.0);
  return vec4(cellColor(cell, 0), ink * alpha);
}`,
})
