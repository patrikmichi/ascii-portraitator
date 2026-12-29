import { describe, expect, it } from 'vitest'
import { createPainter, resample, type Bitmap, type CellContext } from '../../src/engine'
import { autoLevels } from '../../src/effects/adjust/auto'
import { parseRecipe, registry } from '../../src/effects'
import { edgeAscii } from '../../src/effects/styles/edgeAscii'

/** An opaque gray image from the brightness, 0 to 255, at each pixel. */
function gray(width: number, height: number, value: (x: number, y: number) => number): Bitmap {
  const data = new Uint8ClampedArray(width * height * 4)
  for (let i = 0; i < width * height; i++) data.set([...Array<number>(3).fill(value(i % width, Math.floor(i / width))), 255], i * 4)
  return { width, height, data }
}

describe('the dense alias', () => {
  const dense = (style: object) => parseRecipe({ version: 1, style: { id: 'dense', ...style } }).style

  it('is ASCII at 228 columns, which params can change', () => {
    expect(dense({})).toMatchObject({ id: 'ascii', params: { columns: 228, set: 'standard' } })
    expect(dense({ params: { columns: 100 } }).params.columns).toBe(100)
  })

  it.each([
    ['null params', { params: null }, 'style.params'],
    ['a list of params', { params: [] }, 'style.params'],
    ['an unknown field', { size: 3 }, 'style.size'],
    ['an unknown param', { params: { dots: 3 } }, 'style.params.dots'],
  ])('refuses %s', (_, style, field) => {
    expect(() => dense(style)).toThrow(expect.objectContaining({ field }))
  })
})

describe('automatic exposure', () => {
  it.each([
    ['one light gray', () => 190],
    ['light grays close together', (x: number) => 180 + (x % 21)],
    ['a full range', (x: number) => x],
  ])('brings the median of %s to the middle', (_, value) => {
    const { black, gain } = autoLevels(gray(256, 4, value))
    const values = Array.from({ length: 256 }, (_, x) => value(x) / 255).sort((a, b) => a - b)
    expect((values[128]! - black) * gain).toBeCloseTo(0.45, 1)
  })
})

/** Even marks, denser from one to the next, so that shape says nothing and tone decides. */
const shapes = () => Float32Array.from({ length: 80 * 9 }, (_, i) => Math.floor(i / 9) / 80)

describe('grids', () => {
  const paramsOf = (id: string) => ({ ...parseRecipe({ version: 1, style: { id } }).style.params, columns: 320 })

  it.each(registry.styles)('$id fits a texture for a crop thirty times as high as wide', (style) => {
    const params = paramsOf(style.id)
    const { columns, rows } = style.grid(params, 30, 4096)
    const usual = style.grid(params, 1)
    const small: CellContext = {
      params,
      columns: 8,
      rows: 8,
      seed: 1,
      shapes,
      painter: createPainter({ mode: 'palette', background: '#000000', ink: '#FFFFFF' }, []),
      sample: (width, height) => gray(width, height, (x) => (x * 255) / width),
    }
    expect(rows * style.cells(small).planes).toBeLessThanOrEqual(4096)
    // The cells keep their shape.
    expect(rows / columns / 30 / (usual.rows / usual.columns)).toBeCloseTo(1, 1)
  })

  it('keeps every column of a tall crop that fits', () => {
    const braille = registry.styles.find((each) => each.id === 'braille')!
    expect(braille.grid(paramsOf('braille'), 10, 8192)).toEqual({ columns: 640, rows: 6400 })
  })

  it('counts color planes against the texture only, and rows against the cap of all grids', () => {
    const [voxel, braille] = ['voxel', 'braille'].map((id) => registry.styles.find((each) => each.id === id)!)
    expect(voxel!.grid(paramsOf('voxel'), 16, 16384)).toEqual(voxel!.grid(paramsOf('voxel'), 16, 1e6))
    expect(voxel!.grid(paramsOf('voxel'), 16, 16384).columns).toBe(320)
    expect(braille!.grid(paramsOf('braille'), 30, 16384).rows).toBeLessThanOrEqual(8192)
  })
})

it('a contour at one side does not hide one at the other side', () => {
  // A weak step along the left border, and a strong one along the right. The rows below
  // hold the full range of tones, so that neither step is stretched or clipped.
  const photo = gray(80, 60, (x, y) => (y >= 48 ? (x < 40 ? 0 : 255) : x < 2 ? 70 : x < 78 ? 120 : 255))
  const params = { columns: 20, edges: 1, fill: false, invert: false }
  const context: CellContext = {
    params,
    columns: 20,
    rows: 10,
    seed: 1,
    shapes,
    painter: createPainter({ mode: 'palette', background: '#000000', ink: '#FFFFFF' }, []),
    sample: (columns, rows) => resample(photo, columns, rows),
  }
  const { glyphs, index } = edgeAscii.cells(context)
  const first = Array.from({ length: 7 }, (_, row) => glyphs[index[row * 20]!])
  expect(first).toEqual(Array(7).fill('|'))
})

describe('pixel sort', () => {
  it('draws nothing around the subject where no line is sorted, or by no amount', () => {
    const sort = registry.post.find((each) => each.id === 'pixel-sort')!
    const usual = Object.fromEntries(sort.params.map((param) => [param.id, param.default]))
    const moves = (params: object) => ({
      spills: sort.spills!({ ...usual, ...params }),
      reach: sort.passes[0]!.reach!({ ...usual, ...params }),
    })
    expect(moves({}).spills).toBe(true)
    expect(moves({}).reach).toBeCloseTo(0.11, 2)
    expect(moves({ lines: 0 })).toEqual({ spills: false, reach: 0 })
    expect(moves({ amount: 0 })).toEqual({ spills: false, reach: 0 })
  })
})

describe('photo adjustments', () => {
  it('run noise reduction first and clarity on the tones as graded', () => {
    expect(registry.adjustments.map((each) => each.id)).toEqual([
      'noise', 'auto', 'exposure', 'highlights', 'shadows', 'brightness', 'contrast', 'gamma', 'clarity', 'saturation', 'blur',
      'sharpen',
    ])
  })

  it.each([
    ['noise', 0, 0, 1],
    ['exposure', 0, -2, 2],
    ['highlights', 0, -1, 1],
    ['shadows', 0, -1, 1],
    ['clarity', 0, -1, 1],
  ])('has %s off by default and refuses it out of range', (id, initial, min, max) => {
    const recipe = (adjust: object) => parseRecipe({ version: 1, style: { id: 'ascii' }, adjust })
    expect(recipe({}).adjust[id]).toBe(initial)
    expect(() => recipe({ [id]: max + 0.1 })).toThrow(`adjust.${id}: must be a number from ${min} to ${max}`)
  })
})
