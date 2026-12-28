import { describe, expect, it } from 'vitest'
import {
  createPainter,
  leaveOut,
  type Bitmap,
  type CellContext,
  type CellGrid,
  type Params,
} from '../../../src/engine'
import { parseRecipe, registry } from '../../../src/effects'

/** Rings of light and dark, so that every part of the picture has edges and tones of its own. */
const photo = (width: number, height: number): Bitmap => {
  const data = new Uint8ClampedArray(width * height * 4).fill(255)
  for (let i = 0; i < width * height; i++) {
    const [x, y] = [(i % width) / width - 0.4, Math.floor(i / width) / height - 0.45]
    data.fill(128 + 100 * Math.sin(Math.hypot(x, y) * 23) + 27 * x, i * 4, i * 4 + 3)
  }
  return { width, height, data }
}

/** The cells a style draws at a coverage, as the renderer makes them. */
function cells(id: string, coverage: number, changes: Params = {}, sample = photo): CellGrid {
  const style = registry.styles.find((each) => each.id === id)!
  const params = { ...parseRecipe({ version: 1, style: { id } }).style.params, columns: 32, ...changes }
  const { columns, rows } = style.grid(params, 1.25)
  const intensity = { brightness: 0, contrast: 0, coverage }
  const context: CellContext = {
    params,
    columns,
    rows,
    seed: 1,
    shapes: () => new Float32Array((style.characters?.(params)?.length ?? 0) * 9),
    painter: createPainter({ mode: 'photo', background: '#000000', ink: '#FFFFFF' }, [], intensity),
    sample,
  }
  return leaveOut(style.cells(context), coverage)
}

const covered = (grid: CellGrid) => grid.coverage.reduce((sum, value) => sum + Number(value > 0), 0)

/** Everything but the coverage of the cells left out. */
function expectTheRestUnchanged(id: string) {
  const whole = cells(id, 1)
  const part = cells(id, 0.5)
  // Compared as bytes: cell by cell takes minutes on the finest grids.
  const same = (a: Uint8Array | Uint16Array, b: Uint8Array | Uint16Array) =>
    Buffer.from(a.buffer).equals(Buffer.from(b.buffer))
  expect(same(part.index, whole.index), `${id} index`).toBe(true)
  expect(same(part.colors, whole.colors), `${id} colors`).toBe(true)
  expect(part.coverage.filter((value, cell) => value && value !== whole.coverage[cell])).toHaveLength(0)
  expect(covered(part) / covered(whole), id).toBeGreaterThan(0.35)
  expect(covered(part) / covered(whole), id).toBeLessThan(0.65)
  expect(covered(cells(id, 0)), id).toBe(0)
}

describe('coverage', () => {
  // These draw freely over the image from fields of tone, color and direction.
  it.each([
    'cmyk-halftone',
    'comic',
    'concentric-rings',
    'contour-map',
    'flow-lines',
    'oil-paint',
    'paper-cut',
    'pencil-sketch',
    'risograph',
    'spiral',
    'woodcut',
  ])('leaves the fields of %s as they are', expectTheRestUnchanged, 60_000)

  // These carry something from cell to cell, which the cells left out must not change.
  it.each(['dither', 'engraved', 'wave-lines', 'word-fill'])(
    'leaves the other cells of %s as they are',
    expectTheRestUnchanged,
  )
})

describe('coverage of the marks that show', () => {
  /** Black on the left beside a ramp of light, as large as the grid asked for. */
  const dim = (width: number, height: number): Bitmap => {
    const data = new Uint8ClampedArray(width * height * 4).fill(255)
    for (let i = 0; i < width * height; i++) data.fill(Math.max(0, (i % width) / width - 0.4) * 425, i * 4, i * 4 + 3)
    return { width, height, data }
  }
  const even = (width: number, height: number): Bitmap => {
    const data = new Uint8ClampedArray(width * height * 4).fill(128)
    for (let i = 3; i < data.length; i += 4) data[i] = 255
    return { width, height, data }
  }

  it.each(['ascii', 'edge-ascii', 'word-fill', 'typewriter', 'braille', 'stipple', 'halftone', 'dither', 'full-block'])(
    'are what coverage takes its share of in %s',
    (id) => {
      const style = registry.styles.find((each) => each.id === id)!
      const params = { ...parseRecipe({ version: 1, style: { id } }).style.params, columns: 48 }
      const { columns, rows } = style.grid(params, 1)
      for (const [sample, contrast] of [[dim, 0], [even, -1]] as const) {
        const drawn = (coverage: number) => {
          const intensity = { brightness: 0, contrast, coverage }
          const painter = createPainter({ mode: 'palette', background: '#000000', ink: '#FFFFFF' }, [], intensity)
          // Character shapes that differ, so that matching by shape has something to choose by.
          const shapes = () =>
            Float32Array.from({ length: (style.characters?.(params)?.length ?? 0) * 9 }, (_, i) => Math.floor(i / 9) / 100)
          const context: CellContext = { params, columns, rows, seed: 1, shapes, painter, sample }
          const grid = leaveOut(style.cells(context), coverage)
          const shows = (cell: number): boolean => {
            if (grid.glyphs.length) {
              const struck = Array.from({ length: grid.planes - 1 }, (_, i) => grid.colors[((i + 1) * columns * rows + cell) * 3]!)
              const marks = id === 'typewriter' ? [grid.index[cell]!, ...struck] : [grid.index[cell]!]
              // Word fill paints faint letters in the color of the sheet.
              return marks.some((mark) => grid.glyphs[mark] !== ' ') && (id !== 'word-fill' || grid.colors[cell * 3]! > 0)
            }
            if (['braille', 'stipple', 'halftone'].includes(id)) return grid.index[cell]! > 0
            return grid.colors[cell * 3]! > 0
          }
          return [...grid.coverage.keys()].filter((cell) => grid.coverage[cell] && shows(cell))
        }
        const all = new Set(drawn(1))
        for (const coverage of [0.25, 0.5]) {
          const part = drawn(coverage)
          expect(part.filter((cell) => !all.has(cell))).toHaveLength(0)
          expect(part.length / all.size).toBeCloseTo(coverage, 2)
        }
      }
    },
  )
})

describe('no coverage', () => {
  // A subject in the middle, with nothing around it.
  const cutOut = (width: number, height: number): Bitmap => {
    const drawn = photo(width, height)
    for (let i = 0; i < width * height; i++) {
      if (Math.hypot((i % width) / width - 0.5, Math.floor(i / width) / height - 0.5) > 0.3) drawn.data[i * 4 + 3] = 0
    }
    return drawn
  }

  it.each(registry.styles.map(({ id }) => id))(
    'leaves no cell of %s',
    (id) => {
      expect(covered(cells(id, 0, {}, cutOut))).toBe(0)
    },
    60_000,
  )
})

/** Cells that are drawn as one mark, numbered alike. */
const marksOf = {
  // The lattice of smallest triangles, of which each cell says how many times its leaf was halved.
  triangles: ({ columns, rows, index }: CellGrid) =>
    Array.from({ length: columns * rows }, (_, cell) => {
      const up = cell % 2
      const j = Math.floor(cell / columns)
      const i = Math.floor((cell % columns) / 2) - Math.floor(j / 2) - 1
      const size = 4 >> index[cell]!
      const [a, b] = [(i + (up ? 2 : 1) / 3) / size, (j + (up ? 2 : 1) / 3) / size]
      return `${size},${Math.floor(a)},${Math.floor(b)},${(((a % 1) + 1) % 1) + (((b % 1) + 1) % 1) > 1}`
    }),
  // Studs joined to the one before make one brick with it.
  'toy-bricks': ({ columns, rows, index }: CellGrid) => {
    let brick = 0
    return Array.from({ length: columns * rows }, (_, cell) => (index[cell]! & 1 ? brick : ++brick))
  },
}

describe('coverage of marks of several cells', () => {
  it.each(['triangles', 'toy-bricks'] as const)('keeps or leaves out every mark of %s whole', (id) => {
    const changes: Params = id === 'triangles' ? { columns: 24, detail: 0.2 } : {}
    const whole = cells(id, 1, changes)
    const marks = marksOf[id](whole)
    for (const coverage of [0.2, 0.35, 0.5, 0.65, 0.8]) {
      const part = cells(id, coverage, changes)
      const kept = new Map<unknown, Set<boolean>>()
      marks.forEach((mark, cell) => {
        // Cells outside the subject are never drawn by themselves.
        if (!whole.coverage[cell]) return
        const found = kept.get(mark) ?? kept.set(mark, new Set()).get(mark)!
        found.add(part.kept![cell] === 2)
      })
      expect(kept.size).toBeLessThan(covered(whole))
      expect([...kept.values()].filter((found) => found.size > 1)).toHaveLength(0)
      expect(Math.abs(covered(part) / covered(whole) - coverage)).toBeLessThan(0.1)
      expect(part.index).toEqual(whole.index)
      expect(part.colors).toEqual(whole.colors)
    }
  })
})

describe('coverage of cells in the color of the sheet', () => {
  /** Black on the left beside a ramp of light, much of which these styles paint like the sheet. */
  const dim = (width: number, height: number): Bitmap => {
    const data = new Uint8ClampedArray(width * height * 4).fill(255)
    for (let i = 0; i < width * height; i++) data.fill(Math.max(0, (i % width) / width - 0.4) * 425, i * 4, i * 4 + 3)
    return { width, height, data }
  }

  // A transparent or photo backdrop shows them, so they thin out with the rest.
  // With the settings and the ink that leave many of its cells in the color of the sheet.
  it.each([
    ['dither', {}, '#FFFFFF'],
    ['half-block', { flat: 1 }, '#FFFFFF'],
    ['full-block', { flat: 1 }, '#FFFFFF'],
    ['poster-ink', { tones: 2 }, '#FFFFFF'],
    ['hex-mosaic', {}, '#030303'],
    ['word-fill', {}, '#FFFFFF'],
    ['falling-code', {}, '#030303'],
  ] as const)(
    'takes its share of all the cells of %s',
    (id, changes, ink) => {
      const style = registry.styles.find((each) => each.id === id)!
      const params = { ...parseRecipe({ version: 1, style: { id } }).style.params, columns: 48, ...changes }
      const { columns, rows } = style.grid(params, 1)
      const drawn = (coverage: number) => {
        const intensity = { brightness: 0, contrast: 0, coverage }
        const painter = createPainter({ mode: 'palette', background: '#000000', ink }, [], intensity)
        const context: CellContext = { params, columns, rows, seed: 1, shapes: () => new Float32Array(), painter, sample: dim }
        return covered(leaveOut(style.cells(context), coverage))
      }
      const all = drawn(1)
      for (const coverage of [0.99, 0.5]) expect(Math.abs(drawn(coverage) - all * coverage)).toBeLessThanOrEqual(2)
    },
  )
})

describe('coverage of circles', () => {
  /** A light round body below small dim specks, each no larger than a disc or two. */
  const specks = (width: number, height: number): Bitmap => {
    const drawn: Bitmap = { width, height, data: new Uint8ClampedArray(width * height * 4) }
    for (let i = 0; i < width * height; i++) {
      const [column, row] = [i % width, Math.floor(i / width)]
      const [x, y] = [column / width, row / height]
      const body = Math.hypot(x - 0.5, y - 0.75) < 0.2
      const speck = y < 0.55 && column % 20 < 8 && row % 20 < 8
      if (body || speck) drawn.data.set([body ? 255 : 90, body ? 255 : 90, body ? 255 : 90, 255], i * 4)
    }
    return drawn
  }

  it('takes its share of the area the discs cover on the subject', () => {
    const whole = cells('circle-packing', 1, {}, specks)
    const { columns, rows, colors } = whole
    // The plate has one sample to a cell, so this is the subject as the style saw it.
    const subject = specks(columns, rows)
    /** How much of the subject the discs of the drawn cells cover, in cells. */
    const area = (grid: CellGrid) => {
      const covered = new Float64Array(columns * rows)
      for (let cell = 0; cell < columns * rows; cell++) {
        if (!grid.coverage[cell]) continue
        // The middle from the cell and the radius, in sixteenths of a cell, as the style holds them.
        const [a, b, c] = colors.subarray((columns * rows + cell) * 3, (columns * rows + cell) * 3 + 3)
        const [d, e, f] = colors.subarray((2 * columns * rows + cell) * 3, (2 * columns * rows + cell) * 3 + 3)
        const x = (cell % columns) + (a! * 256 + b! - 32768) / 16
        const y = Math.floor(cell / columns) + (c! * 256 + d! - 32768) / 16
        const radius = (e! * 256 + f!) / 16
        for (let row = Math.max(0, Math.floor(y - radius)); row < Math.min(rows, y + radius); row++) {
          for (let column = Math.max(0, Math.floor(x - radius)); column < Math.min(columns, x + radius); column++) {
            if (Math.hypot(column + 0.5 - x, row + 0.5 - y) <= radius) covered[row * columns + column] = subject.data[(row * columns + column) * 4 + 3]! / 255
          }
        }
      }
      return covered.reduce((sum, value) => sum + value, 0)
    }
    const all = area(whole)
    for (const share of [0.25, 0.5, 0.75]) {
      expect(Math.abs(area(cells('circle-packing', share, {}, specks)) / all - share)).toBeLessThan(0.01)
    }
  })
})
