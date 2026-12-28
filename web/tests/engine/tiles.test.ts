import { describe, expect, it } from 'vitest'
import { cuts, margin } from '../../src/engine/tiles'

describe('cuts', () => {
  it('keeps a chain that fits in one rendering', () => {
    expect(cuts([[], [0.05], [0.05]], 1000, 384)).toEqual([])
  })

  it('cuts before the step that would not fit, so that each rendering does', () => {
    const steps = [[], [0.18], [0.08], [0.15], [0.02, 0.02]]
    const starts = cuts(steps, 2048, 768)
    expect(starts).toEqual([3])
    const bounds = [0, ...starts, steps.length]
    for (let i = 0; i + 1 < bounds.length; i++) {
      expect(margin(steps.slice(bounds[i], bounds[i + 1]).flat(), 2048)).toBeLessThanOrEqual(768)
    }
  })

  it('leaves a step that alone reaches too far in a rendering of its own', () => {
    expect(cuts([[], [0.1], [0.5], [0.1]], 1000, 384)).toEqual([2, 3])
  })
})
