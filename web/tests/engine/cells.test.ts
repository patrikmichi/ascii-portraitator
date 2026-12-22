import { describe, expect, it } from 'vitest'
import {
  antialias,
  createPainter,
  createRenderer,
  createRegistry,
  detectSwatches,
  framing,
  hash,
  parseRecipe,
  resample,
  toneRange,
  toneStyle,
  type Bitmap,
} from '../../src/engine'
import { fontCoverage } from '../../src/engine/font'
import { blur, premultiply } from '../../src/engine/sample'
import { margin, margins, planTiles } from '../../src/engine/tiles'
import fontUrl from '../../public/fonts/DejaVuSansMono-Bold.ttf?inline'
import { portrait } from '../fixtures/portrait'

function bitmap(width: number, pixels: number[][]): Bitmap {
  return { width, height: pixels.length / width, data: new Uint8ClampedArray(pixels.flat()) }
}

describe('sampling', () => {
  it('averages the area of each sample, weighting color by alpha', () => {
    const source = bitmap(2, [
      [200, 0, 0, 255],
      [0, 100, 0, 0],
      [100, 0, 0, 255],
      [0, 100, 0, 0],
    ])
    expect([...resample(source, 1, 1).data]).toEqual([150, 0, 0, 128])
  })

  it('splits pixels between samples and leaves what is outside transparent', () => {
    const source = bitmap(3, [
      [0, 0, 0, 255],
      [90, 90, 90, 255],
      [210, 210, 210, 255],
    ])
    expect([...resample(source, 2, 1).data]).toEqual([30, 30, 30, 255, 170, 170, 170, 255])
    expect([...resample(source, 2, 1, { x: -3, y: 0, width: 6, height: 1 }).data]).toEqual([
      0, 0, 0, 0, 100, 100, 100, 255,
    ])
  })

  it('blends neighboring tones without changing coverage', () => {
    const stripes = bitmap(
      16,
      Array.from({ length: 256 }, (_, i) => (i % 16 < 8 ? [0, 0, 0, 255] : [255, 255, 255, 255])),
    )
    const samples = resample(stripes, 2, 2)
    antialias(stripes, samples)
    expect(samples.data[0]).toBeGreaterThan(0)
    expect(samples.data[4]).toBeLessThan(255)
    expect(samples.data[3]).toBe(255)
  })
})

describe('transparency', () => {
  const edge = bitmap(2, [
    [255, 255, 255, 255],
    [0, 0, 0, 0],
  ])

  it('gives transparent pixels no color of their own', () => {
    const image = bitmap(2, [
      [200, 100, 50, 128],
      [9, 9, 9, 0],
    ])
    expect([...premultiply(image).data]).toEqual([100, 50, 25, 128, 0, 0, 0, 0])
    expect(image.data[0]).toBe(200)
  })

  it('keeps white white when blurred next to transparency', () => {
    const { data } = blur(premultiply(edge))
    expect(data[3]).toBeLessThan(255)
    expect([...data.slice(0, 3)]).toEqual([data[3], data[3], data[3]])
  })
})

describe('tones and colors', () => {
  it('stretches the visible range within limits', () => {
    const gray = (v: number) => [v, v, v, 255]
    const range = toneRange(bitmap(3, [gray(40), gray(200), [255, 255, 255, 0]]))
    expect(range.lower).toBeCloseTo(40 / 255)
    expect(range.upper).toBeCloseTo(0.5)
    expect(() => toneRange(bitmap(1, [[0, 0, 0, 100]]))).toThrow('no visible subject')
  })

  it('runs the palette from background through accent to ink', () => {
    const painter = createPainter({ mode: 'palette', background: '#000000', ink: '#FFFFFF', accent: '#FF0000' }, [])
    expect(painter.paint([0, 0, 0], 1, 0)).toEqual([0, 0, 0])
    expect(painter.paint([0, 0, 0], 1, 0.63)).toEqual([255, 0, 0])
    expect(painter.paint([0, 0, 0], 1, 1)).toEqual([255, 255, 255])
    expect(painter.lightInk).toBe(true)
  })

  it('keeps cell colors in photo mode, or the nearest detected one', () => {
    const colors = { mode: 'photo', background: '#000000', ink: '#FFFFFF' } as const
    expect(createPainter(colors, []).paint([10, 20, 30], 1, 0.5)).toEqual([10, 20, 30])
    expect(createPainter(colors, [[0, 0, 0], [12, 22, 32]]).paint([10, 20, 30], 0.5, 1)).toEqual([6, 11, 16])
  })

  it('finds the colors of an image', () => {
    const image = bitmap(2, [
      [250, 0, 0, 255],
      [0, 0, 250, 255],
      [250, 0, 0, 255],
      [0, 0, 250, 255],
    ])
    expect(detectSwatches(image, 4).map(String).sort()).toEqual(['0,0,250', '250,0,0'])
  })
})

describe('framing', () => {
  const { image, mask } = portrait(200, 250)
  const cutout = { ...image, data: new Uint8ClampedArray(image.data) }
  mask.data.forEach((alpha, i) => (cutout.data[i * 4 + 3] = alpha))

  it('centers a square on the subject and widens it to the aspect', () => {
    const square = framing(cutout, '1:1')
    expect(square.width).toBe(square.height)
    expect(Math.abs(square.x + square.width / 2 - 100)).toBeLessThanOrEqual(1)
    const wide = framing(cutout, '16:9')
    expect(wide.width / wide.height).toBeCloseTo(16 / 9)
    expect(wide.height).toBe(square.height)
  })

  it('stays inside a photo without a cutout', () => {
    expect(framing(image, '1:1', true)).toEqual({ x: 0, y: 25, width: 200, height: 200 })
  })
})

describe('tiles', () => {
  it('cover the image once', () => {
    const tiles = planTiles(2500, 1000, 1024)
    expect(tiles.map((tile) => [tile.x, tile.width, tile.height])).toEqual([
      [0, 1024, 1000],
      [1024, 1024, 1000],
      [2048, 452, 1000],
    ])
  })

  it('add the reaches of passes that read neighbors', () => {
    expect(margin([0.01, 0, 0.002], 1000)).toBe(11 + 3)
  })

  it('surround them only along an axis that is cut', () => {
    expect(margins(3000, 2000, 1024, 14)).toEqual({ x: 14, y: 14 })
    expect(margins(3000, 900, 1024, 14)).toEqual({ x: 14, y: 0 })
    expect(margins(1024, 1025, 1024, 14)).toEqual({ x: 0, y: 14 })
    expect(margins(8192, 8192, 8192, 14)).toEqual({ x: 0, y: 0 })
  })
})

describe('render options', () => {
  it.each([0, -1, 1.5, Number.NaN, Infinity])('refuses a tile size of %s', async (tileSize) => {
    const registry = createRegistry([toneStyle])
    const recipe = parseRecipe({ version: 1, style: { id: 'tone' } }, registry)
    const rendering = createRenderer(registry).render(portrait(8, 8), recipe, { size: 8, tileSize })
    await expect(rendering).rejects.toThrow('tile size')
  })
})

describe('seeds', () => {
  it('give repeatable numbers below one', () => {
    const values = Array.from({ length: 1000 }, (_, i) => hash(1, i, 0))
    expect(values).toEqual(Array.from({ length: 1000 }, (_, i) => hash(1, i, 0)))
    expect(values.every((value) => value >= 0 && value < 1)).toBe(true)
    expect(hash(2, 0, 0)).not.toBe(hash(1, 0, 0))
  })
})

describe('font', () => {
  it('knows which characters it has', () => {
    const bytes = Uint8Array.from(atob(fontUrl.slice(fontUrl.indexOf(',') + 1)), (c) => c.charCodeAt(0))
    const has = fontCoverage(bytes.buffer)
    for (const character of ' .,:;-+=*%#@Aé░▒▓█▀▄/\\|_') expect(has(character.codePointAt(0)!), character).toBe(true)
    expect(has('漢'.codePointAt(0)!)).toBe(false)
    expect(has(0x1f600)).toBe(false)
  })
})

describe('tone style', () => {
  const photo = portrait(120, 150)
  const recipe = parseRecipe({ version: 1, style: { id: 'tone' } }, createRegistry([toneStyle]))
  const cells = (changes: object = {}) => {
    const params = { ...recipe.style.params, ...changes }
    const { columns, rows } = toneStyle.grid(params, 1.25)
    return toneStyle.cells({
      params,
      columns,
      rows,
      seed: 1,
      painter: createPainter(recipe.color, []),
      sample: (w, h) => resample(photo.image, w, h),
    })
  }

  it('writes a character, color and coverage for each cell', () => {
    const grid = cells()
    expect([grid.columns, grid.rows, grid.glyphs.length]).toEqual([96, 80, 12])
    expect(grid.coverage.every((value) => value === 255)).toBe(true)
    expect(new Set(grid.index).size).toBeGreaterThan(5)
  })

  it('inverts and tints', () => {
    const inverted = cells({ invert: true, mark: 'block' })
    const plain = cells({ mark: 'block', tint: '#FF0000' })
    expect(inverted.index).not.toEqual(plain.index)
    expect(plain.glyphs).toEqual([])
    expect(plain.colors.filter((_, i) => i % 3 !== 0).every((value) => value === 0)).toBe(true)
  })
})
