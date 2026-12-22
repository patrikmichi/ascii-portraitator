import { describe, expect, it } from 'vitest'
import { createPainter, type Bitmap, type CellContext, type Params } from '../../../src/engine'
import { parseRecipe, registry } from '../../../src/effects'

const styleOf = (id: string) => registry.styles.find((each) => each.id === id)!
const paramsOf = (id: string, changes: Params = {}): Params => ({
  ...parseRecipe({ version: 1, style: { id } }).style.params,
  ...changes,
})

/** Cells of a style over an opaque image that gets lighter to the right. */
function context(params: Params, columns: number, rows: number, asked: number[] = []): CellContext {
  return {
    params,
    columns,
    rows,
    seed: 1,
    painter: createPainter({ mode: 'palette', background: '#000000', ink: '#FFFFFF' }, []),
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
