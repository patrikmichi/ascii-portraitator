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

  it('is read from a recipe, and refused out of range', () => {
    const recipe = (intensity?: object) => parseRecipe({ version: 1, style: { id: 'ascii' }, intensity })
    expect(recipe().intensity).toEqual({ brightness: 0, contrast: 0, coverage: 1 })
    expect(recipe({ coverage: 0.4 }).intensity).toEqual({ brightness: 0, contrast: 0, coverage: 0.4 })
    expect(() => recipe({ coverage: 2 })).toThrow('intensity.coverage: must be a number from 0 to 1')
    expect(() => recipe({ glow: 1 })).toThrow('intensity.glow: is not a known field')
  })
})
