import { describe, expect, it } from 'vitest'
import { parseRecipe, registry } from '../../src/effects'
import { createPainter, eachTone, leaveOut, type Bitmap, type Intensity, type Tone } from '../../src/engine'

/** A ramp from black to white, one row. */
const ramp: Bitmap = {
  width: 64,
  height: 4,
  data: Uint8ClampedArray.from({ length: 64 * 4 * 4 }, (_, i) => (i % 4 === 3 ? 255 : ((i >> 2) % 64) * 4)),
}

const tones = (intensity?: Partial<Intensity>): Tone[] => {
  const painter = createPainter({ mode: 'palette', background: '#000000', ink: '#FFFFFF' }, [])
  const found: Tone[] = []
  eachTone(
    ramp,
    intensity ? { ...painter, intensity: { brightness: 0, contrast: 0, coverage: 1, ...intensity } } : painter,
    (tone) => found.push(tone),
  )
  return found
}

const mean = (list: Tone[]) => list.reduce((sum, tone) => sum + tone.strength, 0) / list.length

describe('intensity', () => {
  it('changes nothing at its defaults', () => {
    expect(tones({})).toEqual(tones())
  })

  it('gets more mark from a brighter picture and pushes tones apart with contrast', () => {
    expect(mean(tones({ brightness: 0.5 }))).toBeGreaterThan(mean(tones()) + 0.1)
    expect(mean(tones({ brightness: -0.5 }))).toBeLessThan(mean(tones()) - 0.1)
    const spread = (list: Tone[]) => list.reduce((sum, tone) => sum + Math.abs(tone.strength - mean(list)), 0)
    expect(spread(tones({ contrast: 0.5 }))).toBeGreaterThan(spread(tones()) * 1.1)
    expect(spread(tones({ contrast: -0.8 }))).toBeLessThan(spread(tones()) * 0.5)
  })

  it.each(['palette', 'photo', 'photo-palette'] as const)('changes the colors painted in %s colors', (mode) => {
    const style = registry.styles.find((each) => each.id === 'full-block')!
    const even: Bitmap = { width: 8, height: 4, data: new Uint8ClampedArray(8 * 4 * 4).fill(160) }
    even.data.forEach((_, i) => i % 4 === 3 && (even.data[i] = 255))
    for (const photo of [even, ramp]) {
      const painted = (changes: Partial<Intensity>) => {
        const intensity = { brightness: 0, contrast: 0, coverage: 1, ...changes }
        const colors = { mode, background: '#000000', ink: '#FFFFFF' }
        // The one swatch the photo would give, whichever tone is asked for.
        const painter = createPainter(colors, mode === 'photo-palette' ? [[160, 160, 160]] : [], intensity)
        const { width: columns, height: rows } = photo
        const { params } = parseRecipe({ version: 1, style: { id: 'full-block' } }).style
        const sample = () => ({ ...photo, data: photo.data.slice() })
        const context = { params, columns, rows, seed: 1, shapes: () => new Float32Array(), sample }
        return style.cells({ ...context, painter: { ...painter, intensity } }).colors
      }
      expect(painted({ brightness: -0.5 })).not.toEqual(painted({}))
      expect(painted({ contrast: -0.5 })).not.toEqual(painted({}))
    }
  })

  /** The cells of a style of one tone per cell that are marked at a coverage. */
  const marked = (samples: Bitmap, coverage: number): number[] => {
    const style = registry.styles.find((each) => each.id === 'full-block')!
    const { width: columns, height: rows } = samples
    const { params } = parseRecipe({ version: 1, style: { id: 'full-block' } }).style
    const painter = createPainter({ mode: 'palette', background: '#000000', ink: '#FFFFFF' }, [])
    const sample = () => ({ ...samples, data: samples.data.slice() })
    const grid = leaveOut(style.cells({ params, columns, rows, seed: 1, shapes: () => new Float32Array(), painter, sample }), coverage)
    return [...grid.coverage.keys()].filter((cell) => grid.coverage[cell])
  }

  it('marks the share of cells it covers, the strongest first', () => {
    const all = marked(ramp, 1).length
    for (const coverage of [0.75, 0.5, 0.25]) {
      const cells = marked(ramp, coverage)
      expect(cells.length).toBe(Math.round(all * coverage))
      expect(Math.min(...cells.map((cell) => cell % 64))).toBeGreaterThanOrEqual(Math.floor(64 * (1 - coverage)) - 4)
    }
    expect(marked(ramp, 0)).toEqual([])
  })

  it('keeps exactly its share of cells that tie, scattered over the picture', () => {
    const flat: Bitmap = { width: 64, height: 64, data: new Uint8ClampedArray(64 * 64 * 4).fill(255) }
    for (const coverage of [0.01, 0.3, 0.5, 0.99]) {
      const cells = marked(flat, coverage)
      expect(cells.length).toBe(Math.round(4096 * coverage))
      expect(marked(flat, coverage)).toEqual(cells)
      // Each half of the picture, across and down, has about half of them.
      for (const half of [(cell: number) => cell % 64 < 32, (cell: number) => cell < 2048]) {
        expect(Math.abs(cells.filter(half).length / cells.length - 0.5)).toBeLessThan(0.15)
      }
    }
  })

  it('covers the strongest marks, a faint sample before an almost transparent one', () => {
    // White that is nearly clear, then black, gray and white that are opaque.
    const samples: Bitmap = {
      width: 4,
      height: 1,
      data: new Uint8ClampedArray([255, 255, 255, 20, 0, 0, 0, 255, 96, 96, 96, 255, 255, 255, 255, 255]),
    }
    expect(marked(samples, 0.5)).toEqual([2, 3])
  })

  it('is read from a recipe, and refused out of range', () => {
    const recipe = (intensity?: object) => parseRecipe({ version: 1, style: { id: 'ascii' }, intensity })
    expect(recipe().intensity).toEqual({ brightness: 0, contrast: 0, coverage: 1 })
    expect(recipe({ coverage: 0.4 }).intensity).toEqual({ brightness: 0, contrast: 0, coverage: 0.4 })
    expect(() => recipe({ coverage: 2 })).toThrow('intensity.coverage: must be a number from 0 to 1')
    expect(() => recipe({ glow: 1 })).toThrow('intensity.glow: is not a known field')
  })
})
