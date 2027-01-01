/** How long each picture of a canvas loops, from the branches of before through every saved form. */
import { expect, test } from 'vitest'
import { parseGraph, parseRecipe } from '../../../src/effects'
import { loopOf, type Recipe } from '../../../src/engine'
import { secondsOf } from '../../../src/editor/motion/recipe'
import { pictureOfDoc } from '../../../src/editor/document/picture'
import { plainOf, readCanvas } from '../../../src/editor/document/saved'
import { onCanvas } from '../../../src/editor/document/state'
import { committed, openedDoc, presetDoc, reduce, start, type Action, type Doc } from '../../../src/editor/history'
import { readKept, settingsEntry } from '../../../src/editor/keep/record'

const source = { kind: 'look' as const, id: 'classic' }
const still = (style: string, seconds?: number) =>
  parseRecipe({ version: 1, style: { id: style }, ...(seconds && { motion: { seconds, effects: [] } }) })

/** Work as it was kept before the canvas. */
function before(branches: readonly Recipe[], merges?: readonly object[], selected = branches.length - 1) {
  return {
    version: merges ? 2 : 1,
    photo: 'p',
    cutout: false,
    picture: false,
    branches,
    selected,
    ...(merges && { merges }),
    sources: branches.map(() => source),
    strengths: branches.map(() => null),
    positions: {},
  }
}

function read(settings: unknown): Doc {
  const read = readKept({ photo: { id: 'p', name: 'me.png', blob: new Blob() }, settings, mask: undefined, picture: undefined })
  if (read.kind !== 'work') throw new Error(read.kind)
  return read.work.doc
}
const resaved = (doc: Doc) => read(JSON.parse(JSON.stringify(settingsEntry({ doc, cutout: false }, 'p'))))
const choose = (style: string): Action => ({ type: 'canvas', update: (now) => ({ ...now, chosen: style }) })
/** The length of the picture of each style, as each is chosen. */
const lengths = (doc: Doc) =>
  doc.canvas
    ? doc.canvas.graph.nodes.filter((node) => node.type === 'style').map(({ id }) => secondsOf(pictureOfDoc(reduce(start(doc), choose(id)).present)))
    : [secondsOf(pictureOfDoc(doc))]

const two = (first: number | undefined, second: number | undefined) => before([still('ascii', first), still('halftone', second)])

test.each([
  ['one picture', before([still('ascii', 8)]), [8]],
  ['two still ones', two(8, 8), [8, 8]],
  ['two of their own', two(2, 8), [2, 8]],
])('%s keep their loop lengths, saved again and again', (_, saved, expected) => {
  const opened = read(saved)
  expect(lengths(opened)).toEqual(expected)
  expect(lengths(resaved(resaved(opened)))).toEqual(expected)
})

test('a merged picture that only its effect moves keeps its length', () => {
  const post = parseRecipe({ version: 1, style: { id: 'ascii' }, post: [{ id: 'crt', params: { rate: 1 } }] }).post
  const opened = read(before([still('ascii', 8), still('halftone', 8)], [{ inputs: [1, 2], blend: 'normal', opacity: 0.5, post, seed: 1 }]))
  expect(secondsOf(pictureOfDoc(opened))).toBe(8)
  expect(secondsOf(pictureOfDoc(resaved(opened)))).toBe(8)
})

test.each([
  ['a lone recipe, a card moved', onCanvas({ recipe: still('ascii'), source }, (canvas) => ({ ...canvas, positions: { photo: { x: 1, y: 1 } } })), true],
  ['two styles', read(two(undefined, undefined)), false],
])('a length set while nothing moves stays: %s', (_, doc, plain) => {
  const set = committed(reduce(start(doc), { type: 'edit', update: (now) => parseRecipe({ ...now, motion: { seconds: 8, effects: [] } }) }))
  expect(secondsOf(pictureOfDoc(set))).toBe(8)
  expect(secondsOf(pictureOfDoc(resaved(set)))).toBe(8)
  // A lone picture is saved as the recipe it is.
  expect(plainOf(set) !== undefined).toBe(plain)
})

test('a length set changes the shown picture only', () => {
  const set = reduce(start(read(two(2, 8))), { type: 'edit', update: (now) => parseRecipe({ ...now, motion: { seconds: 5, effects: [] } }) })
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
  expect(loopOf(graph)).toBe(7)
  expect(loopOf({ ...graph, output: 'b' })).toBe(4)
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
