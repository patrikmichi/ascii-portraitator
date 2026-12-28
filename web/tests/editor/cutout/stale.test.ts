import { expect, it } from 'vitest'
import { createClaims, forPhoto, keptChoice, replaces } from '../../../src/editor/cutout/stale'

const photo = () => ({ width: 1, height: 1 }) as ImageData

it('lets the newest import land, and none once its opening is over', () => {
  let open = Symbol()
  const first = open
  const claims = createClaims(() => open)
  const older = claims.claim()
  const newer = claims.claim()
  expect([older(), newer()]).toEqual([false, true])
  claims.drop()
  expect(newer()).toBe(false)

  const last = claims.claim()
  open = Symbol()
  expect(last()).toBe(false)
  // Opening the same photo once more is another opening, not a return to the first.
  expect(open).not.toBe(first)
})

it('drops a question about sending a photo once its opening is over', () => {
  const [first, second] = [Symbol(), Symbol()]
  const asked = { opening: first, model: 'fal:model' }
  expect(forPhoto(asked, first)).toBe(asked)
  expect(forPhoto(asked, second)).toBeUndefined()
  expect(forPhoto(undefined, second)).toBeUndefined()
})

it('forgets a fal.ai choice for good once its opening is over, so that reopening the sample sends nothing', () => {
  const [first, again] = [Symbol(), Symbol()]
  const remote = { opening: first, remote: 'fal:model' }
  expect(keptChoice(remote, first)).toBe(remote)
  expect(keptChoice(remote, again)).toBeUndefined()

  const local = { opening: first }
  expect(keptChoice(local, again)).toBe(local)
})

it('says when another mask has landed on the photo, and not when the same one is shown again', () => {
  const [image, other] = [photo(), photo()]
  const [first, second] = [{}, {}]
  const had = { image, mask: first }
  expect(replaces(had, { image, mask: second })).toBe(true)
  expect(replaces(had, { image, mask: first })).toBe(false)
  expect(replaces(had, { image: other, mask: second })).toBe(false)
  expect(replaces(undefined, had)).toBe(false)
})
