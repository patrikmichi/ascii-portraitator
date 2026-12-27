import { describe, expect, it } from 'vitest'
import { parseRecipe } from '../../src/effects'
import { createPainter, eachTone, type Bitmap, type Intensity, type Tone } from '../../src/engine'

/** A ramp from black to white, one row. */
const ramp: Bitmap = {
  width: 64,
  height: 4,
  data: Uint8ClampedArray.from({ length: 64 * 4 * 4 }, (_, i) => (i % 4 === 3 ? 255 : ((i >> 2) % 64) * 4)),
}

const tones = (intensity?: Partial<Intensity>, mode: 'palette' | 'photo' = 'palette'): Tone[] => {
  const painter = createPainter({ mode, background: '#000000', ink: '#FFFFFF' }, [])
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

  it('shifts the colors only where the marks take them from the photo', () => {
    expect(tones({ brightness: 0.5 }, 'photo')[10]!.color[0]).toBeGreaterThan(tones()[10]!.color[0])
    expect(tones({ brightness: 0.5 })[10]!.color).toEqual(tones()[10]!.color)
  })

  it('marks the share of cells it covers, the lightest first', () => {
    const all = tones().length
    for (const coverage of [0.75, 0.5, 0.25]) {
      const marked = tones({ coverage })
      expect(marked.length / all).toBeCloseTo(coverage, 1)
      expect(mean(marked)).toBeGreaterThan(mean(tones()))
    }
    expect(tones({ coverage: 0 })).toEqual([])
  })

  it('keeps exactly its share of cells that tie, scattered over the picture', () => {
    const flat: Bitmap = { width: 64, height: 64, data: new Uint8ClampedArray(64 * 64 * 4).fill(255) }
    const painter = createPainter({ mode: 'palette', background: '#000000', ink: '#FFFFFF' }, [])
    for (const coverage of [0.01, 0.3, 0.5, 0.99]) {
      const marked = () => {
        const found: number[] = []
        eachTone(flat, { ...painter, intensity: { brightness: 0, contrast: 0, coverage } }, ({ cell }) => found.push(cell))
        return found
      }
      const cells = marked()
      expect(cells.length).toBe(Math.round(4096 * coverage))
      expect(marked()).toEqual(cells)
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
    const painter = createPainter({ mode: 'palette', background: '#000000', ink: '#FFFFFF' }, [])
    const found: number[] = []
    eachTone(samples, { ...painter, intensity: { brightness: 0, contrast: 0, coverage: 0.5 } }, ({ cell }) => found.push(cell))
    expect(found).toEqual([2, 3])
  })

  it('is read from a recipe, and refused out of range', () => {
    const recipe = (intensity?: object) => parseRecipe({ version: 1, style: { id: 'ascii' }, intensity })
    expect(recipe().intensity).toEqual({ brightness: 0, contrast: 0, coverage: 1 })
    expect(recipe({ coverage: 0.4 }).intensity).toEqual({ brightness: 0, contrast: 0, coverage: 0.4 })
    expect(() => recipe({ coverage: 2 })).toThrow('intensity.coverage: must be a number from 0 to 1')
    expect(() => recipe({ glow: 1 })).toThrow('intensity.glow: is not a known field')
  })
})
