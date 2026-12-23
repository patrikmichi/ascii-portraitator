import { describe, expect, it } from 'vitest'
import { createPainter, luma, type Bitmap, type CellContext, type Colors, type Params, type Rgb } from '../../../src/engine'
import { parseRecipe, registry } from '../../../src/effects'

const styleOf = (id: string) => registry.styles.find((each) => each.id === id)!
const paramsOf = (id: string, changes: Params = {}): Params => ({
  ...parseRecipe({ version: 1, style: { id } }).style.params,
  ...changes,
})

/** Cells of a style over an opaque image that gets lighter to the right. */
function context(
  params: Params,
  columns: number,
  rows: number,
  asked: number[] = [],
  mode: Colors['mode'] = 'palette',
): CellContext {
  return {
    params,
    columns,
    rows,
    seed: 1,
    shapes: () => new Float32Array(),
    painter: createPainter({ mode, background: '#000000', ink: '#FFFFFF' }, []),
    sample: (width, height): Bitmap => {
      asked.push(width * height)
      const data = new Uint8ClampedArray(width * height * 4).fill(255)
      for (let i = 0; i < width * height; i++) data.fill(((i % width) * 255) / width, i * 4, i * 4 + 3)
      return { width, height, data }
    },
  }
}

describe('samples of the photo', () => {
  it.each(['stained-glass', 'low-poly'])('%s asks for no more than memory can take', (id) => {
    const style = styleOf(id)
    const params = paramsOf(id, { columns: 320 })
    // Four times as high as wide.
    const { columns, rows } = style.grid(params, 4)
    const asked: number[] = []
    style.cells(context(params, columns, rows, asked))
    expect(Math.max(...asked)).toBeLessThanOrEqual(4_000_000)
  }, 60_000)

  it.each(['stained-glass', 'low-poly'])('%s keeps eight across a mark in the usual grid', (id) => {
    const style = styleOf(id)
    const params = paramsOf(id)
    const { columns, rows } = style.grid(params, 1.25)
    const asked: number[] = []
    style.cells(context(params, columns, rows, asked))
    expect(asked).toContain(columns * rows * 64)
  })
})

describe('circle packing', () => {
  it('holds the middles of its circles on a grid taller than 4096 rows', () => {
    const [columns, rows] = [24, 6000]
    const grid = styleOf('circle-packing').cells(context(paramsOf('circle-packing'), columns, rows))
    let far = 0
    let held = 0
    for (let cell = 0; cell < columns * rows; cell++) {
      if (!grid.coverage[cell]) continue
      const [first, second] = [1, 2].map((plane) => grid.colors.subarray((plane * columns * rows + cell) * 3))
      const read = (high: number, low: number) => (high * 256 + low - 32768) / 16
      const radius = (second![1]! * 256 + second![2]!) / 16
      // The circle of a cell is the nearest one: the cell's corner is about a radius from its middle.
      const away = Math.hypot(read(first![0]!, first![1]!), read(first![2]!, second![0]!))
      if (away > radius + 4) far++
      held++
    }
    expect(held).toBeGreaterThan(columns * rows * 0.5)
    expect(far).toBe(0)
  }, 60_000)
})

describe('inverting', () => {
  /** How much lighter the right half of the cells is than the left one, from their index or their color. */
  function rise(id: string, mode: Colors['mode'], invert: boolean, by: 'index' | 'color') {
    const style = styleOf(id)
    const params = paramsOf(id, { invert })
    const { columns, rows } = style.grid(params, 1)
    const grid = style.cells(context(params, columns, rows, [], mode))
    const halves = [0, 0]
    for (let cell = 0; cell < columns * rows; cell++) {
      const [r, g, b] = grid.colors.subarray(cell * 3, cell * 3 + 3)
      halves[Number(cell % columns >= columns / 2)]! += by === 'index' ? grid.index[cell]! / 255 : luma([r!, g!, b!])
    }
    return (halves[1]! - halves[0]!) / (columns * rows)
  }

  const modes = ['palette', 'photo'] as const
  const colored = ['full-block', 'half-block', 'hex-mosaic', 'mosaic', 'poster-ink', 'voxel', 'dither']
    .concat(['cmyk-halftone', 'risograph', 'comic', 'paper-cut', 'low-poly', 'stained-glass', 'triangles'])
    .concat(['circle-packing', 'toy-bricks', 'cross-stitch', 'knit', 'fuse-beads', 'oil-paint', 'falling-code'])
  it.each(modes.flatMap((mode) => colored.map((id) => [id, mode] as const)))('turns the colors of %s over in %s mode', (id, mode) => {
    expect(rise(id, mode, false, 'color')).toBeGreaterThan(0.05)
    expect(rise(id, mode, true, 'color')).toBeLessThan(-0.05)
  })

  it('shows the detected colors as on a film negative', () => {
    const style = styleOf('full-block')
    const params = paramsOf('full-block', { invert: true })
    const swatches: Rgb[] = [[230, 180, 150], [60, 40, 30]]
    const painter = createPainter({ mode: 'photo-palette', background: '#000000', ink: '#FFFFFF' }, swatches)
    const { colors } = style.cells({ ...context(params, 10, 1), painter })
    expect([...colors.subarray(0, 3)]).toEqual([195, 215, 225])
    expect([...colors.subarray(27, 30)]).toEqual([25, 75, 105])
  })

  it.each(modes)('turns the cuts of a woodcut and the shading of a pencil sketch over in %s mode', (mode) => {
    expect(rise('woodcut', mode, false, 'index')).toBeGreaterThan(0.05)
    expect(rise('woodcut', mode, true, 'index')).toBeLessThan(-0.05)
    expect(rise('pencil-sketch', mode, false, 'index')).toBeLessThan(-0.05)
    expect(rise('pencil-sketch', mode, true, 'index')).toBeGreaterThan(0.05)
  })
})

describe('the grid', () => {
  it('of triangles is no wider than a texture', () => {
    const { grid } = styleOf('triangles')
    const params = paramsOf('triangles', { columns: 320 })
    expect(grid(params, 1, 2048).columns).toBeLessThanOrEqual(2048)
    expect(grid(params, 1, 4096)).toEqual(grid(params, 1))
  })
})

describe('Edge ASCII without a fill', () => {
  it('leaves the shapes of characters alone and draws only contours', () => {
    const params = paramsOf('edge-ascii', { fill: false })
    const asked: number[] = []
    const untouched = { ...context(params, 40, 20, asked), shapes: () => expect.fail('asked for shapes') }
    const grid = styleOf('edge-ascii').cells(untouched)
    expect(grid.glyphs[0]).toBe(' ')
    expect(grid.index.some((index) => index === 0)).toBe(true)
    // The contours and the tones, and no zones of the cells.
    expect(asked).toHaveLength(2)
  })
})
