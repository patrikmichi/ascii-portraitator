import { expect, it } from 'vitest'
import { createPreviewScale } from '../../src/editor/previewScale'

const after = (...frames: [ms: number, scale: number][]) => {
  const scale = createPreviewScale()
  for (const frame of frames) scale.note(...frame)
  return scale.value
}

it('keeps the full size where a frame is drawn in time', () => {
  expect(after([4, 1], [30, 1], [28, 1])).toBe(1)
})

it('draws smaller, in steps, only after two slow frames', () => {
  expect(after([200, 1])).toBe(1)
  expect(after([12, 1], [200, 1], [11, 1])).toBe(1)
  expect(after([50, 1], [52, 1])).toBe(0.75)
  expect(after([110, 1], [120, 1])).toBe(0.5)
  expect(after([4000, 1], [4000, 1])).toBe(0.25)
})

it('grows again a step at a time, with room to spare', () => {
  const scale = createPreviewScale()
  for (const ms of [120, 120]) scale.note(ms, 1)
  expect(scale.value).toBe(0.5)
  // 52ms at full size: 29ms at the next step, which is in time but has nothing to spare.
  for (let i = 0; i < 3; i++) scale.note(13, 0.5)
  expect(scale.value).toBe(0.5)
  scale.note(5, 0.5)
  scale.note(5, 0.5)
  expect(scale.value).toBe(0.75)
  scale.note(11, 0.75)
  expect(scale.value).toBe(1)
})
