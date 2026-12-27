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
function cells(id: string, coverage: number, changes: Params = {}): CellGrid {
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
    sample: photo,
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
