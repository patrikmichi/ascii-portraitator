import { expect, it } from 'vitest'
import { customModel } from '../../../src/editor/cutout/custom'

it('takes an endpoint asked for another kind of answer as another model', () => {
  expect(customModel('fal-ai/birefnet', 'mask').id).not.toBe(customModel('fal-ai/birefnet', 'cutout').id)
  expect(customModel('fal-ai/birefnet', 'mask').id).toBe(customModel('fal-ai/birefnet', 'mask').id)
})
