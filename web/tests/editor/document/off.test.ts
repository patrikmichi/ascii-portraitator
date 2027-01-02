/** Effects switched off on their nodes, which pass their pictures on and keep their settings. */
import { expect, test } from 'vitest'
import { compile, type Graph, type NodeOf } from '../../../src/engine'
import { parseGraph, parseRecipe, registry } from '../../../src/effects'
import { initialDoc } from '../../../src/editor/catalog'
import { chainOf } from '../../../src/editor/document/lens'
import { savedNodes } from '../../../src/editor/document/saved'
import { canvasShown, onCanvas } from '../../../src/editor/document/state'
import { reduce, start, type Doc } from '../../../src/editor/history'

const nodes = (off?: boolean) => [
  { id: 'photo', type: 'photo' },
  { id: '1', type: 'style', input: 'photo', style: { id: 'ascii' } },
  { id: '1:effect:grain', type: 'effect', input: '1', effect: 'grain', params: { amount: 0.9 }, ...(off !== undefined && { off }) },
]
const graph = (off?: boolean): Graph => parseGraph({ version: 3, nodes: nodes(off), output: '1:effect:grain' })
const drawn = (of: Graph) => compile(of, registry, parseRecipe).out
const grain = (of: Graph) => of.nodes.find((node) => node.id === '1:effect:grain') as NodeOf<'effect'> | undefined

test('a graph says that an effect is off, and says nothing of one that is on', () => {
  expect(grain(graph(true))!.off).toBe(true)
  expect(JSON.stringify(graph(false))).toBe(JSON.stringify(graph()))
  expect(graph()).not.toHaveProperty('nodes.2.off')
  expect(() => parseGraph({ version: 3, nodes: nodes('yes' as never) })).toThrow('nodes[2].off')
})

test('an effect that is off draws nothing', () => {
  const without = parseGraph({ version: 3, nodes: nodes().slice(0, 2), output: '1' })
  expect(drawn(graph(true))).toEqual(drawn(without))
  expect(drawn(graph())).not.toEqual(drawn(without))
})

const toggled = (doc: Doc, off: boolean) =>
  reduce(start(doc), {
    type: 'canvas',
    update: (canvas) => ({
      ...canvas,
      graph: parseGraph({ ...canvas.graph, nodes: canvas.graph.nodes.map((node) => (node.type === 'effect' ? { ...node, off } : node)) }),
    }),
  })

const grainy: Doc = { ...initialDoc, recipe: parseRecipe({ version: 1, style: { id: 'ascii' }, post: [{ id: 'grain', params: { amount: 0.9 } }] }) }

test('switched off on the canvas, it leaves the recipe and keeps its settings, in one step', () => {
  const off = toggled(grainy, true)
  expect(off.past).toHaveLength(1)
  expect(off.present.recipe.post).toEqual([])
  expect(off.present.bypassed).toEqual(grainy.recipe.post)
  // One recipe with its switched off effects says it all, as editors before this one read it.
  expect(savedNodes(off.present)).toMatchObject({ bypassed: grainy.recipe.post })
  expect(savedNodes(off.present).canvas).toBeUndefined()
  expect(reduce(off, { type: 'undo' }).present.recipe).toEqual(grainy.recipe)
})

test('a recipe saved with an effect off opens with its node, switched off', () => {
  const doc: Doc = { ...initialDoc, recipe: parseRecipe({ version: 1, style: { id: 'ascii' } }), bypassed: grainy.recipe.post }
  const { graph } = canvasShown(doc).canvas
  expect(graph.nodes.filter((node) => node.type === 'effect')).toMatchObject([{ effect: 'grain', off: true, params: grainy.recipe.post[0]!.params }])
  expect(onCanvas(doc, (canvas) => ({ ...canvas, positions: { photo: { x: 1, y: 1 } } })).bypassed).toEqual(grainy.recipe.post)
})

test('Studio switches it on again with its settings, and a look that is applied takes its node away', () => {
  const off = toggled(grainy, true)
  const on = reduce(off, { type: 'edit', update: (recipe) => ({ ...recipe, post: off.present.bypassed! }) })
  expect(on.present.bypassed).toBeUndefined()
  expect(chainOf(on.present.canvas!.graph, '1')!.tail).toMatchObject([{ effect: 'grain', params: grainy.recipe.post[0]!.params }])
  expect(chainOf(on.present.canvas!.graph, '1')!.off).toEqual([])
  const applied = reduce(off, { type: 'apply', doc: { recipe: parseRecipe({ version: 1, style: { id: 'dither' } }), source: initialDoc.source } })
  expect(applied.present.canvas!.graph.nodes.filter((node) => node.type === 'effect')).toEqual([])
})
