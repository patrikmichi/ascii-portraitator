import { expect, it } from 'vitest'
import { parseRecipe } from '../../src/effects'
import { initialDoc } from '../../src/editor/catalog'
import { sectionReset, sections } from '../../src/editor/inspector/sections'

it('offers to give a section back its settings only when they differ from the look', () => {
  const own = initialDoc.recipe
  expect(sections.map((section) => sectionReset(section, own, own))).toEqual(sections.map(() => undefined))

  const changed = { ...own, faceDetail: 0.1, backdrop: 'transparent' as const }
  expect(sectionReset('colors', changed, own)).toBeUndefined()
  expect(sectionReset('photo', changed, own)!(changed)).toEqual({ ...changed, faceDetail: own.faceDetail })
  expect(sectionReset('style', changed, own)).toBeUndefined()
  expect(sectionReset('layers', changed, own)!(changed)).toEqual({ ...changed, backdrop: own.backdrop })
})

const recipe = (post: { id: string; params?: Record<string, unknown> }[]) => parseRecipe({ version: 1, style: { id: 'ascii' }, post })
const ids = (reset: ReturnType<typeof sectionReset>, from: ReturnType<typeof recipe>) => reset!(from).post.map((step) => step.id)

it('resets the color filter with the colors, and the other effects with the effects', () => {
  const own = recipe([{ id: 'grain' }])
  const changed = recipe([{ id: 'color-filter', params: { grayscale: 1 } }, { id: 'duotone' }])
  expect(ids(sectionReset('colors', changed, own), changed)).toEqual(['duotone'])
  const effects = sectionReset('effects', changed, own)
  expect(ids(effects, changed)).toEqual(recipe([{ id: 'color-filter' }, { id: 'grain' }]).post.map((step) => step.id))
  expect(sectionReset('effects', recipe([{ id: 'color-filter' }, { id: 'grain' }]), own)).toBeUndefined()
  expect(sectionReset('colors', own, own)).toBeUndefined()
})
