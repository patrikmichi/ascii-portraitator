import { expect, it } from 'vitest'
import { initialDoc } from '../../src/editor/catalog'
import { snapshot } from '../../src/editor/project/snapshot'
import { handed } from '../../src/masking/mask'

const image = { width: 2, height: 1 } as ImageData
const kept = { image, mask: handed({ width: 2, height: 1, data: new Uint8Array([255, 0]) }), empty: false }

it('saves the mask that was made while the cutout is switched off', () => {
  const project = snapshot('photo', { on: false, kept }, undefined, undefined, initialDoc.recipe)
  expect(project.cutout).toBe(false)
  expect(project.mask).toBe(kept.mask)
})

it('saves no mask where no subject was found and nothing was brushed', () => {
  const empty = { ...kept, empty: true }
  expect(snapshot('photo', { on: true, kept: empty }, undefined, undefined, initialDoc.recipe).mask).toBeUndefined()
})
