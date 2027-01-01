/** Merged pictures in project files, share links, saved looks and the work kept on the device. */
import { afterEach, expect, test, vi } from 'vitest'
import { readBranches } from '../../../src/editor/document/old'
import { presetDoc, reduce, start, textsLeftOut, type Doc } from '../../../src/editor/history'
import { readKept, settingsEntry } from '../../../src/editor/keep/record'
import { loadPresets, storePresets } from '../../../src/editor/presets'
import { readProject, writeProject, type Decode } from '../../../src/editor/project/file'
import { painted, readLink, readLook, shareLink } from '../../../src/editor/project/share'
import { uncutNotices } from '../../../src/export'
import { parseRecipe, stylesIn } from '../../../src/effects'
import { type MergedRecipe, type MergeMask } from '../../../src/engine'
import { pictureOfDoc } from '../../../src/editor/document/picture'
import { savedNodes } from '../../../src/editor/document/saved'
import { showing } from '../../../src/editor/document/state'

const source = { kind: 'look' as const, id: 'x' }
const content = (style: string) => ({ recipe: parseRecipe({ version: 1, style: { id: style } }), source })
const shape: MergeMask = { source: 'shape', invert: false, softness: 0, strokes: [{ erase: false, radius: 0.1, points: [0.5, 0.5] }] }

const post = parseRecipe({ version: 1, style: { id: 'ascii' }, post: [{ id: 'vignette' }, { id: 'grain' }] }).post
/** A saved project of two looks merged, and the document it opens as. */
const saved = (mask: MergeMask = shape, looks = [content('ascii').recipe, content('dither').recipe], selected = 1) => ({
  branches: looks,
  selected,
  merges: [{ inputs: [1, 2], blend: 'screen', opacity: 0.5, mask, post: post.filter(({ id }) => id === 'grain'), bypassed: post.filter(({ id }) => id === 'vignette'), seed: 1 }],
})
const merged = (...given: Parameters<typeof saved>): Doc => showing(content('ascii'), readBranches(saved(...given), () => source))
const picture = (mask?: MergeMask) => pictureOfDoc(merged(mask)) as MergedRecipe

const image = { width: 2, height: 2, data: new Uint8ClampedArray(16).fill(255) }
const decode: Decode = async () => image

test('a project with merges is of a version that editors before them refuse, and opens with them', async () => {
  const all = merged()
  const doc: Doc = { ...all, canvas: { ...all.canvas!, positions: { '3': { x: 1, y: 2 } } } }
  const written = await writeProject(image, { name: 'me', mask: undefined, cutout: false, frame: undefined, recipe: doc.recipe, ...savedNodes(doc) })
  expect(JSON.parse(await written.text()).version).toBe(5)
  const opened = await readProject(written, decode)
  expect(opened.canvas).toEqual(doc.canvas)
  const off = opened.canvas!.graph.nodes.flatMap((node) => (node.type === 'effect' && node.off ? [node.effect] : []))
  expect(off).toEqual(saved().merges[0]!.bypassed.map(({ id }) => id))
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
  const shown = pictureOfDoc(present)
  expect(stylesIn(shown).flatMap((look) => look.texts ?? [])).toEqual(texts.texts)
  if (!present.canvas) return
  // On the side on top, where they are not covered, which is chosen so that they can be edited.
  expect((shown as MergedRecipe).nodes.flatMap((node) => (node.type === 'look' ? [node.texts !== undefined] : []))).toEqual([false, true])
  expect(present.recipe.texts).toEqual(texts.texts)
})

const lettered = (...contents: string[]) =>
  parseRecipe({ version: 1, style: { id: 'ascii' }, texts: contents.map((content) => ({ content, x: 0.5, y: 0.5 })) }).texts!
const shownTexts = (doc: Doc) =>
  stylesIn(pictureOfDoc(doc)).flatMap((look) => look.texts ?? []).map(({ content }) => content)
const apply = (history: ReturnType<typeof start>, recipe: Parameters<typeof presetDoc>[0]['recipe']) =>
  reduce(history, { type: 'apply', doc: presetDoc({ id: 'x', name: 'x', recipe }) })

test('a second merged look keeps the texts that the first one took, and each is one step to undo', () => {
  const before = start({ recipe: { ...content('ascii').recipe, texts: lettered('Name') }, source })
  const first = apply(before, picture())
  const second = apply(first, picture())
  expect(shownTexts(second.present)).toEqual(['Name'])
  const once = reduce(second, { type: 'undo' })
  expect(shownTexts(once.present)).toEqual(['Name'])
  expect(reduce(once, { type: 'undo' }).present.canvas).toBeUndefined()
})

test('a merged look takes the texts of every side of the shown picture, those on top first', () => {
  const sided = merged(shape, ['Below', 'Above'].map((text) => ({ ...content(text === 'Below' ? 'ascii' : 'dither').recipe, texts: lettered(text) })), 0)
  const { present } = apply(start(sided), picture())
  // The one on top is last, so that it is still drawn over the other.
  expect(shownTexts(present)).toEqual(['Below', 'Above'])
  expect(present.recipe.texts?.map(({ content }) => content)).toEqual(['Below', 'Above'])
})

test('what does not fit is left out from below, and told', () => {
  const now = merged(shape, [lettered('a', 'b', 'c'), lettered('x', 'y', 'z')].map((texts, i) => ({ ...content(i ? 'dither' : 'ascii').recipe, texts })))
  const doc = presetDoc({ id: 'x', name: 'x', recipe: picture() })
  expect(textsLeftOut(doc, now)).toBe(2)
  // The three on top and the topmost of those below, in the order they are drawn in.
  expect(shownTexts(apply(start(now), picture()).present)).toEqual(['c', 'x', 'y', 'z'])
  expect(textsLeftOut(presetDoc({ id: 'x', name: 'x', recipe: content('ascii').recipe }), now)).toBe(0)
})

test('a mask made of the cutout says what it does without one', () => {
  const masked = (source: 'person' | 'background' | 'light', invert = false) => picture({ source, invert, softness: 0 })
  expect(uncutNotices(masked('person'))).toEqual(['The photo is not cut out, so the person mask covers everything: the top input shows everywhere.'])
  expect(uncutNotices(masked('background'))[0]).toContain('covers nothing')
  expect(uncutNotices(masked('person', true))[0]).toContain('covers nothing')
  expect(uncutNotices(masked('light'))).toEqual([])
})

test('the work kept on the device holds merges, under a number that editors before them leave alone', () => {
  const doc = merged()
  const entry = (given: Doc) => settingsEntry({ doc: given, cutout: false }, 'p')
  expect(entry(doc).version).toBe(3)
  expect(entry(content('ascii')).version).toBe(1)
  const photo = { id: 'p', name: 'me.png', blob: new Blob() }
  const read = readKept({ photo, settings: JSON.parse(JSON.stringify(entry(doc))), mask: undefined, picture: undefined })
  expect(read.kind).toBe('work')
  if (read.kind !== 'work') return
  expect(read.work.doc.canvas).toEqual(doc.canvas)
  expect(readKept({ photo, settings: { ...entry(doc), version: 4 }, mask: undefined, picture: undefined })).toEqual({ kind: 'newer' })
})

test('a look saved of the shown picture leaves its nodes and their places', () => {
  const doc = merged({ source: 'person', invert: false, softness: 0 })
  const before = start({ ...doc, canvas: { ...doc.canvas!, positions: { '3': { x: 1, y: 2 } } } })
  const saved = { id: 'mine', name: 'Mine', recipe: pictureOfDoc(before.present) }
  const { present, past } = reduce(before, { type: 'apply', doc: presetDoc(saved) })
  expect(present.canvas).toEqual(before.present.canvas)
  expect(present.source).toMatchObject({ kind: 'preset', id: 'mine' })
  expect(past).toHaveLength(0)
})
