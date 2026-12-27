import { expect, it } from 'vitest'
import { forPhoto } from '../../../src/editor/cutout/stale'

const photo = () => ({ width: 1, height: 1 }) as ImageData

it('drops a question about sending a photo once another photo is open', () => {
  const [first, second] = [photo(), photo()]
  const asked = { image: first, model: 'fal:model' }
  expect(forPhoto(asked, first)).toBe(asked)
  expect(forPhoto(asked, second)).toBeUndefined()
  expect(forPhoto(undefined, second)).toBeUndefined()
})
