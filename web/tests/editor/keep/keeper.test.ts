import { expect, test } from 'vitest'
import { parseRecipe } from '../../../src/effects'
import { openedDoc } from '../../../src/editor/history'
import type { Entries } from '../../../src/editor/keep/db'
import { createKeeper, type State } from '../../../src/editor/keep/keeper'
import { readKept } from '../../../src/editor/keep/record'
import { onCanvas, written } from '../../../src/editor/document/state'

const recipe = (columns: number) => parseRecipe({ version: 1, style: { id: 'ascii', params: { columns } } })
const state = (columns: number, photo = new Blob(['one'])): State => ({
  name: 'me.jpg',
  photo,
  mask: { width: 2, height: 1, data: new Uint8Array([0, 255]) },
  cutout: true,
  doc: {
    ...onCanvas(openedDoc('Saved', recipe(columns)), (canvas) => ({ ...canvas, positions: { photo: { x: 1, y: 2 } } })),
    strokes: [{ erase: true, radius: 2, points: [1, 1] }],
  },
})

/** A store that finishes each write when told to. */
function store() {
  const writes: { entries: Entries; done(): void; fail(): void }[] = []
  const write = (entries: Entries) =>
    new Promise<void>((done, fail) => writes.push({ entries, done, fail: () => fail(new Error('full')) }))
  return { writes, write }
}

const tick = () => new Promise((resolve) => setTimeout(resolve))
const keys = (entries: Entries) => Object.keys(entries).sort()

test('writes each part only when it is another', async () => {
  const { writes, write } = store()
  const keeper = createKeeper(write, () => {})
  const first = state(90)
  keeper.save(first)
  writes[0]!.done()
  await tick()
  keeper.save(first)
  keeper.save({ ...first, doc: written({ ...first.doc, recipe: recipe(100) }) })
  expect(writes.map(({ entries }) => keys(entries))).toEqual([['mask', 'photo', 'picture', 'pictures', 'settings'], ['settings']])
})

test('removes the stored background picture once there is none', async () => {
  const { writes, write } = store()
  const keeper = createKeeper(write, () => {})
  const first = state(90)
  const picture = { file: new Blob(['two']), tone: 0.5, shape: 1 }
  keeper.save({ ...first, doc: { ...first.doc, picture } })
  writes[0]!.done()
  await tick()
  keeper.save(first)
  expect('picture' in writes[1]!.entries && writes[1]!.entries.picture).toBeUndefined()
  expect(keys(writes[1]!.entries)).toEqual(['picture', 'settings'])
})

test('holds the settings of a photo back until it has arrived, and writes it in full when the tab is left', async () => {
  const { writes, write } = store()
  const keeper = createKeeper(write, () => {})
  const first = state(90)
  keeper.save(first)
  keeper.save({ ...first, doc: written({ ...first.doc, recipe: recipe(100) }) })
  expect(writes).toHaveLength(1)
  keeper.save({ ...first, doc: written({ ...first.doc, recipe: recipe(110) }) }, true)
  expect(keys(writes[1]!.entries)).toEqual(['mask', 'photo', 'picture', 'pictures', 'settings'])
})

test('holds the settings back while a mask is on its way too', async () => {
  const { writes, write } = store()
  const keeper = createKeeper(write, () => {})
  const first = state(90)
  keeper.save(first)
  writes[0]!.done()
  await tick()
  const next = { ...first, mask: { width: 2, height: 1, data: new Uint8Array([9, 9]) } }
  keeper.save(next)
  keeper.save({ ...next, doc: written({ ...next.doc, recipe: recipe(100) }) })
  expect(writes).toHaveLength(2)
  writes[1]!.done()
  await tick()
  expect(keys(writes[2]!.entries)).toEqual(['settings'])
})

test('leaves no picture of the work before in the store, also when it does not know what that held', () => {
  const { writes, write } = store()
  createKeeper(write, () => {}).save(state(90))
  expect('pictures' in writes[0]!.entries).toBe(true)
  expect(writes[0]!.entries.pictures).toBeUndefined()
})

test('removes the stored mask once there is none', async () => {
  const { writes, write } = store()
  const keeper = createKeeper(write, () => {})
  const first = state(90)
  keeper.save(first)
  writes[0]!.done()
  await tick()
  keeper.save({ ...first, mask: undefined })
  expect(keys(writes[1]!.entries)).toContain('mask')
  expect(writes[1]!.entries.mask).toBeUndefined()
})

test('writes everything again after a failure, and says when it is kept once more', async () => {
  const { writes, write } = store()
  const told: boolean[] = []
  const keeper = createKeeper(write, (error) => told.push(error !== undefined))
  const first = state(90)
  keeper.save(first)
  writes[0]!.fail()
  await tick()
  keeper.save(first)
  expect(keys(writes[1]!.entries)).toEqual(['mask', 'photo', 'picture', 'pictures', 'settings'])
  writes[1]!.done()
  await tick()
  expect(told).toEqual([true, false])
})

test('writes nothing as the tab is left after a write was refused', async () => {
  const { writes, write } = store()
  const keeper = createKeeper(write, () => {})
  const first = state(90)
  keeper.save(first)
  writes[0]!.fail()
  await tick()
  keeper.save(first, true)
  expect(writes).toHaveLength(1)
  keeper.save(first)
  expect(writes).toHaveLength(2)
})

test('reads back what it wrote', () => {
  const { writes, write } = store()
  const written = state(90)
  createKeeper(write, () => {}).save(written)
  const read = readKept(writes[0]!.entries)
  if (read.kind !== 'work') throw new Error(read.kind)
  const { doc, mask, cutout } = read.work
  expect(doc.recipe).toEqual(written.doc.recipe)
  expect(doc.strokes).toEqual(written.doc.strokes)
  expect(doc.source).toEqual(written.doc.source)
  expect([mask?.data, doc.canvas?.positions, cutout]).toEqual([written.mask!.data, written.doc.canvas?.positions, true])
})

test.each([
  ['a mask of another size than it says', (entries: Entries) => ((entries.mask as { width: number }).width = 3)],
  ['strokes that are none', (entries: Entries) => ((entries.settings as { strokes: unknown }).strokes = [{ erase: 1 }])],
  ['no photo', (entries: Entries) => delete entries.photo],
  ['the photo of other settings', (entries: Entries) => ((entries.photo as { id: string }).id = 'other')],
])('takes work with %s for damaged', (_, spoil) => {
  const { writes, write } = store()
  createKeeper(write, () => {}).save(state(90))
  spoil(writes[0]!.entries)
  expect(readKept(writes[0]!.entries).kind).toBe('damaged')
})
