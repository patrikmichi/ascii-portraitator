import { expect, it } from 'vitest'
import { createClaims, forPhoto } from '../../../src/editor/cutout/stale'

const photo = () => ({ width: 1, height: 1 }) as ImageData

it('lets the newest import land, and none once another photo is open', () => {
  let open = photo()
  const claims = createClaims(() => open)
  const older = claims.claim()
  const newer = claims.claim()
  expect([older(), newer()]).toEqual([false, true])
  claims.drop()
  expect(newer()).toBe(false)

  const last = claims.claim()
  open = photo()
  expect(last()).toBe(false)
})

it('drops a question about sending a photo once another photo is open', () => {
  const [first, second] = [photo(), photo()]
  const asked = { image: first, model: 'fal:model' }
  expect(forPhoto(asked, first)).toBe(asked)
  expect(forPhoto(asked, second)).toBeUndefined()
  expect(forPhoto(undefined, second)).toBeUndefined()
})
