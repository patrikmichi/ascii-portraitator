/** A canvas saved and read back, and the files of before opened as one. */
import { readFileSync } from 'node:fs'
import { expect, test } from 'vitest'
import { graphOf, parseGraph, parseRecipe } from '../../../src/effects'
import type { Graph } from '../../../src/engine'
import { plainOf, readCanvas } from '../../../src/editor/document/saved'
import { onCanvas, showing, viewOf } from '../../../src/editor/document/state'
import { reduce, start } from '../../../src/editor/history'
import type { Doc } from '../../../src/editor/history'
import { readKept, settingsEntry } from '../../../src/editor/keep/record'
import { readProject, writeProject } from '../../../src/editor/project/file'
import { readBranches } from '../../../src/editor/flow/branches'
import { pictureOfDoc } from '../../../src/editor/document/picture'
import type { Bitmap } from '../../../src/engine'

const recipe = parseRecipe({ version: 1, style: { id: 'ascii' }, post: [{ id: 'grain' }] })
const source = { kind: 'look' as const, id: 'classic' }
const single: Doc = { recipe, source }
const image: Bitmap = { width: 2, height: 2, data: new Uint8ClampedArray(16).fill(255) }
const decode = async () => image

/** A style over a style, and a switch with nothing wired: more than branches say. */
const free: Graph = parseGraph({
  version: 3,
  nodes: [
    { id: 'photo', type: 'photo' },
    { id: 'under', type: 'style', input: 'photo', style: { id: 'halftone' } },
    { id: 'over', type: 'style', input: 'under', style: { id: 'ascii' } },
    { id: 'spare', type: 'switch' },
  ],
  output: 'over',
})
const positions = { over: { x: 4, y: 5 } }
const onFree = onCanvas(single, () => ({ graph: free, positions, chosen: 'under' }))

test('a chain is a recipe and the places of its cards', () => {
  const chain = onCanvas(single, (canvas) => ({ ...canvas, positions: { photo: { x: 1, y: 2 } } }))
  expect(plainOf(chain)).toEqual({ positions: { photo: { x: 1, y: 2 } }, bypassed: undefined })
})

test('a canvas of one node more than a recipe says is not', () => {
  expect(viewOf(onFree)).toBeUndefined()
  expect(plainOf(onFree)).toBeUndefined()
  const idle = onCanvas(single, (canvas) => ({
    ...canvas,
    graph: { ...graphOf(recipe), nodes: [...graphOf(recipe).nodes, { id: 'seen', type: 'export', input: 'grain' }] },
  }))
  expect(plainOf(idle)).toBeUndefined()
})

test('the chosen style is what the document shows', () => {
  expect(onFree.recipe.style.id).toBe('halftone')
})

test('a canvas comes back from a project, under a number that versions before it refuse', async () => {
  const file = await writeProject(image, { name: 'me.png', mask: undefined, cutout: false, frame: undefined, recipe: onFree.recipe, canvas: onFree.canvas })
  expect(JSON.parse(await file.text()).version).toBe(5)
  const opened = await readProject(file, decode)
  expect(opened.canvas).toEqual(onFree.canvas)
  expect(opened.recipe).toEqual(onFree.recipe)
})

test('a canvas comes back from the kept work with its places and chosen style', () => {
  const entry = JSON.parse(JSON.stringify(settingsEntry({ doc: onFree, cutout: false }, 'p')))
  expect(entry.version).toBe(3)
  const photo = { id: 'p', name: 'me.png', blob: new Blob() }
  const read = readKept({ photo, settings: entry, mask: undefined, picture: undefined })
  if (read.kind !== 'work') throw new Error(read.kind)
  expect(read.work.doc.canvas).toEqual(onFree.canvas)
  expect(read.work.doc.source).toEqual(onFree.source)
  expect(read.work.doc.recipe).toEqual(onFree.recipe)
})

test.each([
  ['a graph that is none', { graph: { version: 3 }, positions: {} }],
  ['places that are none', { graph: free, positions: { over: { x: 'a', y: 1 } } }],
  ['a chosen node that is no name', { graph: free, positions: {}, chosen: 3 }],
])('refuses %s', (_, saved) => {
  expect(() => readCanvas(saved)).toThrow()
})

const fixture = (name: string) => readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8')
const json = (value: unknown) => JSON.parse(JSON.stringify(value)) as unknown

test.each(['single', 'branches', 'merged', 'several', 'moving', 'rewired'])('a project and kept work of before show what they showed: %s', async (name) => {
  const expected = JSON.parse(fixture('expected.json'))[name]
  const project = await readProject(new Blob([fixture(`${name}.portraitator`)]), decode)
  const branches = readBranches(project.branches!, () => source)
  const doc = showing(single, branches, project.positions)
  expect(json(pictureOfDoc(doc))).toEqual(expected.outputs[expected.shown])

  const settings = JSON.parse(fixture(`${name}.kept.json`))
  const photo = { id: 'photo-1', name: 'me.png', blob: new Blob() }
  const read = readKept({ photo, settings, mask: undefined, picture: undefined })
  if (read.kind !== 'work') throw new Error(read.kind)
  expect(json(pictureOfDoc(read.work.doc))).toEqual(expected.outputs[expected.shown])
})

test('choosing another style is no step, and a moved node is one', () => {
  const history = start(onFree)
  const chosen = reduce(history, { type: 'canvas', update: (canvas) => ({ ...canvas, chosen: 'over' }) })
  expect([chosen.present.recipe.style.id, chosen.past.length]).toEqual(['ascii', 0])
  const moved = reduce(chosen, { type: 'canvas', update: (canvas) => ({ ...canvas, positions: { over: { x: 9, y: 9 } } }) })
  expect(moved.past).toHaveLength(1)
  expect(reduce(moved, { type: 'undo' }).present.canvas).toEqual(chosen.present.canvas)
})
