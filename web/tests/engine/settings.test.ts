import { describe, expect, it } from 'vitest'
import { parseRecipe, registry } from '../../src/effects'
import { createPainter, resample, type CellGrid, type Colors } from '../../src/engine'
import { portrait } from '../fixtures/portrait'

/** The settings that change the cells themselves, which text and SVG show too. */
const { image } = portrait(120, 150)

function cells(
  id: string,
  changes: Record<string, unknown>,
  colors: Colors = { mode: 'photo', background: '#000000', ink: '#FFFFFF' },
): CellGrid {
  const style = registry.styles.find((each) => each.id === id)!
  const { params } = parseRecipe({ version: 1, style: { id, params: { columns: 40, ...changes } } }).style
  return style.cells({
    params,
    ...style.grid(params, 1.25),
    seed: 1,
    painter: createPainter(colors, []),
    shapes: () => new Float32Array(),
    sample: (columns, rows) => resample(image, columns, rows),
  })
}

describe('style settings', () => {
  const colors = (grid: CellGrid) => new Set(Array.from({ length: grid.columns * grid.rows }, (_, i) => String(grid.colors.subarray(i * 3, i * 3 + 3))))

  it.each(['half-block', 'full-block'])('flattens the colors of %s into bands, more of it into fewer', (id) => {
    const [plain, some, most] = [0, 0.3, 1].map((flat) => colors(cells(id, { flat })).size)
    expect(some).toBeLessThan(plain!)
    expect(most).toBeLessThan(some!)
  })

  it('shows more or fewer braille dots', () => {
    const [fewer, usual, more] = [-0.3, 0, 0.3].map((fill) => cells('braille', { fill }).index.filter(Boolean).length)
    expect(fewer).toBeLessThan(usual!)
    expect(more).toBeGreaterThan(usual!)
  })

  it.each([2, 3, 4, 5, 6, 7, 8, 9, 10])('outlines the tones of poster ink that are painted, with %i tones', (tones) => {
    const colors = { mode: 'palette', background: '#000000', ink: '#FFFFFF' } as const
    const { index, coverage, colors: painted } = cells('poster-ink', { tones, columns: 120 }, colors)
    const painter = createPainter(colors, [])
    for (let i = 0; i < coverage.length; i++) {
      if (!coverage[i]) continue
      // The band as the shader reads it from the index.
      const band = Math.floor((index[i]! / 255) * (tones - 1) + 0.5)
      expect([...painted.subarray(i * 3, i * 3 + 3)]).toEqual(painter.paint([0, 0, 0], 1, band / (tones - 1)))
    }
  })

  it.each([
    ['voxel', 'outline', 2],
    ['halftone', 'shape', 'star'],
    ['spiral', 'center', 1],
  ])('refuses a value outside what %s takes for %s', (id, param, value) => {
    expect(() => parseRecipe({ version: 1, style: { id, params: { [param]: value } } })).toThrow(`style.params.${param}`)
  })
})
