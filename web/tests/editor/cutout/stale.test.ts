import { expect, it } from 'vitest'
import { createClaims, forPhoto, keptChoice } from '../../../src/editor/cutout/stale'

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

it('forgets a fal.ai choice for good once its photo is left, so that reopening the sample sends nothing', () => {
  const [sample, other] = [photo(), photo()]
  const remote = { image: sample, remote: 'fal:model' }
  expect(keptChoice(remote, sample)).toBe(remote)
  // The sample opens again as the very same image.
  expect(keptChoice(keptChoice(remote, other), sample)).toBeUndefined()

  const local = { image: sample }
  expect(keptChoice(keptChoice(local, other), sample)).toBe(local)
})
