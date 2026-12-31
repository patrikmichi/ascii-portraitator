/** Merged pictures in project files, share links, saved looks and the work kept on the device. */
import { afterEach, expect, test, vi } from 'vitest'
import { added, savedBranches, single, type Branches } from '../../../src/editor/flow/branches'
import { mergeEffect, merged, pictureOf, setMerge, shownOutput } from '../../../src/editor/flow/merges'
import { presetDoc, reduce, showing, start, type Doc } from '../../../src/editor/history'
import { readKept, settingsEntry } from '../../../src/editor/keep/record'
import { loadPresets, storePresets } from '../../../src/editor/presets'
import { readProject, writeProject, type Decode } from '../../../src/editor/project/file'
import { painted, readLink, readLook, shareLink } from '../../../src/editor/project/share'
import { uncutNotices } from '../../../src/export'
import { parseRecipe } from '../../../src/effects'
import { looksIn, type MergedRecipe, type MergeMask } from '../../../src/engine'

const source = { kind: 'look' as const, id: 'x' }
const content = (style: string) => ({ recipe: parseRecipe({ version: 1, style: { id: style } }), source })
const shape: MergeMask = { source: 'shape', invert: false, softness: 0, strokes: [{ erase: false, radius: 0.1, points: [0.5, 0.5] }] }

function branches(mask: MergeMask = shape): Branches {
  let all = merged(added(single(content('ascii')), content('dither')), 1, 2)
  all = setMerge(all, 3, { blend: 'screen', opacity: 0.5, mask })
  return mergeEffect(mergeEffect(mergeEffect(all, 3, 'grain', 'on'), 3, 'vignette', 'on'), 3, 'vignette', 'off')
}
const picture = (mask?: MergeMask) => pictureOf(branches(mask), 3) as MergedRecipe

const image = { width: 2, height: 2, data: new Uint8ClampedArray(16).fill(255) }
const decode: Decode = async () => image

test('a project with merges is of a version that editors before them refuse, and opens with them', async () => {
  const all = branches()
  const written = await writeProject(image, {
    name: 'me',
    mask: undefined,
    cutout: false,
    frame: undefined,
    recipe: all.list[0]!.recipe,
    branches: savedBranches(all),
    positions: { '3:merge': { x: 1, y: 2 } },
  })
  expect(JSON.parse(await written.text()).version).toBe(4)
  const opened = await readProject(written, decode)
  expect(opened.branches).toEqual(savedBranches(all))
  expect(opened.positions).toEqual({ '3:merge': { x: 1, y: 2 } })
})

const address = { origin: 'https://example.test', hostname: 'example.test', pathname: '/' }

test('a link holds a merged picture, all but a painted shape', () => {
  const soft: MergeMask = { source: 'light', invert: true, softness: 0.3 }
  const whole = picture(soft)
  expect(painted(whole)).toBe(false)
  expect(readLink(new URL(shareLink(whole, address)!).hash)).toEqual(whole)

  expect(painted(picture())).toBe(true)
  const read = readLink(new URL(shareLink(picture(), address)!).hash) as MergedRecipe
  expect(read.nodes.at(-1)).not.toHaveProperty('mask')
  // Copied settings are the whole of it.
  expect(readLook(JSON.stringify(picture()))).toEqual(picture())
})

afterEach(() => vi.unstubAllGlobals())

test('a saved look holds a merged picture', () => {
  const kept = new Map<string, string>()
  vi.stubGlobal('localStorage', { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => kept.set(key, value) })
  const preset = { id: 'a', name: 'Two', recipe: picture() }
  storePresets([preset])
  expect(loadPresets()).toEqual([preset])
})

test('merged saved looks are kept where an editor from before merges never writes', () => {
  const kept = new Map<string, string>()
  vi.stubGlobal('localStorage', { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => kept.set(key, value) })
  const plain = { id: 'p', name: 'One', recipe: content('ascii').recipe }
  const two = { id: 'a', name: 'Two', recipe: picture() }
  expect(storePresets([two, plain])).toBe(true)
  expect(JSON.parse(kept.get('portraitator-presets')!)).toEqual([plain])
  expect(loadPresets()).toEqual([plain, two])
  // An editor from before writes back what it could read of the one list it knows.
  kept.set('portraitator-presets', '[]')
  expect(loadPresets()).toEqual([two])
  storePresets([])
  expect(loadPresets()).toEqual([])
})

test.each([
  ['a plain saved look', content('dither').recipe],
  ['a merged saved look', picture()],
])('%s without texts takes those of the picture it is applied to', (_, recipe) => {
  const texts = parseRecipe({ version: 1, style: { id: 'ascii' }, texts: [{ content: 'Name', x: 0.5, y: 0.5 }] })
  const before = start({ recipe: texts, source })
  const { present } = reduce(before, { type: 'apply', doc: presetDoc({ id: 'x', name: 'x', recipe }) })
  const shown = present.branches ? pictureOf(present.branches, shownOutput(present.branches)) : present.recipe
  expect(looksIn(shown).flatMap((look) => look.texts ?? [])).toEqual(texts.texts)
  if (!present.branches) return
  // On the side on top, where they are not covered.
  expect((shown as MergedRecipe).nodes.map((node) => node.type === 'look' && node.texts !== undefined)).toEqual([false, true, false])
  expect(present.recipe).toBe(present.branches.list.find(({ id }) => id === present.branches!.selected)!.recipe)
})

test('a mask made of the cutout says what it does without one', () => {
  const masked = (source: 'person' | 'background' | 'light', invert = false) => picture({ source, invert, softness: 0 })
  expect(uncutNotices(masked('person'))).toEqual(['The photo is not cut out, so the person mask covers everything: the top input shows everywhere.'])
  expect(uncutNotices(masked('background'))[0]).toContain('covers nothing')
  expect(uncutNotices(masked('person', true))[0]).toContain('covers nothing')
  expect(uncutNotices(masked('light'))).toEqual([])
})

test('the work kept on the device holds merges, under a number that editors before them leave alone', () => {
  const all = branches()
  const doc: Doc = showing({ ...all.list[0]! }, all)
  const entry = (given: Doc) => settingsEntry({ doc: given, cutout: false, positions: {} }, 'p')
  expect(entry(doc).version).toBe(2)
  expect(entry({ ...all.list[0]! }).version).toBe(1)
  const photo = { id: 'p', name: 'me.png', blob: new Blob() }
  const read = readKept({ photo, settings: JSON.parse(JSON.stringify(entry(doc))), mask: undefined, picture: undefined })
  expect(read.kind).toBe('work')
  if (read.kind !== 'work') return
  expect(savedBranches(read.work.doc.branches!)).toEqual(savedBranches(all))
  expect(readKept({ photo, settings: { ...entry(doc), version: 3 }, mask: undefined, picture: undefined })).toEqual({ kind: 'newer' })
})
