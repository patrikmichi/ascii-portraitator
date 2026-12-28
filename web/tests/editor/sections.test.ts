import { expect, it } from 'vitest'
import { initialDoc } from '../../src/editor/catalog'
import { sectionReset, sections } from '../../src/editor/inspector/sections'

it('offers to give a section back its settings only when they differ from the look', () => {
  const own = initialDoc.recipe
  expect(sections.map((section) => sectionReset(section, own, own))).toEqual(sections.map(() => undefined))

  const changed = { ...own, faceDetail: 0.1, backdrop: 'transparent' as const }
  expect(sectionReset('colors', changed, own)).toBeUndefined()
  expect(sectionReset('photo', changed, own)!(changed)).toEqual({ ...changed, faceDetail: own.faceDetail })
  expect(sectionReset('style', changed, own)!(changed)).toEqual({ ...changed, backdrop: own.backdrop })
})
