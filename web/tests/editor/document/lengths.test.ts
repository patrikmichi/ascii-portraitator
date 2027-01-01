/** How long each picture of a canvas loops, from the branches of before through every saved form. */
import { expect, test } from 'vitest'
import { parseGraph, parseRecipe, recipeOf } from '../../../src/effects'
import { loopOf, secondsIn } from '../../../src/engine'
import { secondsOf } from '../../../src/editor/motion/recipe'
import { pictureOfDoc } from '../../../src/editor/document/picture'
import { plainOf, readCanvas } from '../../../src/editor/document/saved'
import { onCanvas, showing, viewOf } from '../../../src/editor/document/state'
import { added, single, type Branches } from '../../../src/editor/flow/branches'
import { merged, mergeById, outputs, setMerge } from '../../../src/editor/flow/merges'
import { committed, openedDoc, presetDoc, reduce, start, type Doc } from '../../../src/editor/history'
import { readKept, settingsEntry } from '../../../src/editor/keep/record'
import { savedBranches } from '../flow/saved'

const source = { kind: 'look' as const, id: 'classic' }
const still = (style: string, seconds?: number) =>
  parseRecipe({ version: 1, style: { id: style }, ...(seconds && { motion: { seconds, effects: [] } }) })

/** Work as it was kept before the canvas. */
function before(branches: Branches) {
  const { merges, ...saved } = savedBranches(branches)
  return {
    version: merges ? 2 : 1,
    photo: 'p',
    cutout: false,
    picture: false,
    ...saved,
    ...(merges && { merges }),
    sources: branches.list.map(() => source),
    strengths: branches.list.map(() => null),
    positions: {},
  }
}

function read(settings: unknown): Doc {
  const read = readKept({ photo: { id: 'p', name: 'me.png', blob: new Blob() }, settings, mask: undefined, picture: undefined })
  if (read.kind !== 'work') throw new Error(read.kind)
  return read.work.doc
}
const resaved = (doc: Doc) => read(JSON.parse(JSON.stringify(settingsEntry({ doc, cutout: false }, 'p'))))
/** The length of the picture of each branch, as each is selected. */
const lengths = (doc: Doc) =>
  viewOf(doc)!.branches.list.map(({ id }) => secondsIn(pictureOfDoc(reduce(start(doc), { type: 'select', id }).present) as never))

const two = (first: number | undefined, second: number | undefined): Branches =>
  added(single({ recipe: still('ascii', first), source }), { recipe: still('halftone', second), source })

test.each([
  ['one picture', single({ recipe: still('ascii', 8), source }), [8]],
  ['two still ones', two(8, 8), [8, 8]],
  ['two of their own', two(2, 8), [2, 8]],
])('%s keep their loop lengths, saved again and again', (_, branches, expected) => {
  const opened = read(before(branches))
  expect(lengths(opened)).toEqual(expected)
  expect(lengths(resaved(resaved(opened)))).toEqual(expected)
})

test('a merged picture that only its effect moves keeps its length', () => {
  let branches = merged(two(8, 8), 1, 2)
  const id = outputs(branches)[0]!
  const post = parseRecipe({ version: 1, style: { id: 'ascii' }, post: [{ id: 'crt', params: { rate: 1 } }] }).post
  branches = { ...branches, merges: [{ ...mergeById(branches, id)!, post }] }
  const opened = read(before(setMerge(branches, id, { opacity: 0.5 })))
  expect(secondsIn(pictureOfDoc(opened) as never)).toBe(8)
  expect(secondsIn(pictureOfDoc(resaved(opened)) as never)).toBe(8)
})

test.each([
  ['a lone recipe, a card moved', onCanvas({ recipe: still('ascii'), source }, (canvas) => ({ ...canvas, positions: { photo: { x: 1, y: 1 } } }))],
  ['two branches', showing({ recipe: still('ascii'), source }, two(undefined, undefined))],
])('a length set while nothing moves stays one that Studio says: %s', (_, doc) => {
  const set = committed(reduce(start(doc), { type: 'edit', update: (now) => parseRecipe({ ...now, motion: { seconds: 8, effects: [] } }) }))
  expect(viewOf(set)).toBeDefined()
  expect(secondsIn(pictureOfDoc(set) as never)).toBe(8)
  expect(secondsIn(pictureOfDoc(resaved(set)) as never)).toBe(8)
  // A lone picture is saved as the recipe it is.
  if (viewOf(doc)!.branches.list.length === 1) expect(plainOf(set)).toBeDefined()
})

test('a length set changes the shown picture only', () => {
  const doc = showing({ recipe: still('ascii'), source }, two(2, 8))
  const set = reduce(start(doc), { type: 'edit', update: (now) => parseRecipe({ ...now, motion: { seconds: 5, effects: [] } }) })
  expect(lengths(set.present)).toEqual([2, 5])
})

test('a style keeps the length of its own in a graph, and the graph draws it', () => {
  const graph = parseGraph({
    version: 3,
    seconds: 4,
    nodes: [
      { id: 'photo', type: 'photo' },
      { id: 'a', type: 'style', input: 'photo', style: { id: 'ascii' }, seconds: 7 },
      { id: 'b', type: 'style', input: 'photo', style: { id: 'dither' } },
    ],
    output: 'a',
  })
  expect(secondsIn(recipeOf(graph)!)).toBe(7)
  expect(secondsIn(recipeOf({ ...graph, output: 'b' })!)).toBe(4)
  expect(() => parseGraph({ ...graph, nodes: [graph.nodes[0], { ...graph.nodes[1], seconds: 11 }] })).toThrow('nodes[1].seconds')
})

const style = (id: string, name: string, seconds: number) => ({ id, type: 'style', input: 'photo', style: { id: name }, seconds })
/** Two lengths in one picture, as only a graph from outside has them. */
const graphs = {
  'a style over another': {
    nodes: [{ id: 'photo', type: 'photo' }, style('under', 'halftone', 8), { ...style('over', 'ascii', 2), input: 'under' }],
    output: 'over',
    drawn: 2,
  },
  'two styles merged': {
    nodes: [{ id: 'photo', type: 'photo' }, style('a', 'halftone', 8), style('b', 'ascii', 2), { id: 'both', type: 'merge', inputs: [{ from: 'a' }, { from: 'b' }] }],
    output: 'both',
    drawn: 8,
  },
  'two styles merged beside the output': {
    nodes: [
      { id: 'photo', type: 'photo' },
      style('a', 'halftone', 8),
      style('b', 'ascii', 2),
      style('c', 'dither', 5),
      { id: 'both', type: 'merge', inputs: [{ from: 'b' }, { from: 'a' }] },
    ],
    output: 'c',
    drawn: 5,
  },
}

test.each(Object.entries(graphs))('a graph from outside shows the length it draws: %s', (_, { drawn, ...given }) => {
  const graph = parseGraph({ version: 3, ...given })
  const opened = [
    openedDoc('Shared look', graph),
    presetDoc({ id: 'p', name: 'p', recipe: graph }),
    read({ version: 3, photo: 'p', cutout: false, picture: false, canvas: { graph, positions: {} }, marks: {} }),
  ]
  for (const doc of [...opened, { ...opened[0]!, canvas: readCanvas({ graph, positions: {} }) }]) {
    const { canvas } = doc
    expect(loopOf(canvas!.graph)).toBe(drawn)
    // Every style shows what the picture it is part of plays.
    for (const node of canvas!.graph.nodes) {
      if (node.type !== 'style') continue
      const chosen = reduce(start(doc), { type: 'canvas', update: (now) => ({ ...now, chosen: node.id }) }).present
      expect(chosen.recipe.motion?.seconds ?? 3).toBe(secondsOf(pictureOfDoc(chosen)))
    }
  }
  const beside = graph.nodes.at(-1)!.id
  expect(loopOf({ ...opened[0]!.canvas!.graph, output: beside })).toBe(loopOf({ ...graph, output: beside }))
})
