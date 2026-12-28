import { expect, it } from 'vitest'
import { initialDoc } from '../../../src/editor/catalog'
import { arrived, type Arrival } from '../../../src/editor/project/arrival'

it('hands the settings of a project to its photo once, and then lets the photo go', () => {
  const image = {} as ImageData
  const held: { current: Arrival | undefined } = { current: { image, doc: initialDoc } }
  expect(arrived(held, image)).toBe(initialDoc)
  expect(held.current).toBeUndefined()

  held.current = { image, doc: initialDoc }
  expect(arrived(held, {} as ImageData)).toBeUndefined()
  expect(held.current).toBeUndefined()
})
