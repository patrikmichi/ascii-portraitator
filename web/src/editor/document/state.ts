/**
 * What the editor's document holds of a graph: the canvas, and what Studio knows of its nodes
 * beside it. The document's `recipe`, `source`, `strength` and `bypassed` are those of the chosen
 * style, read from its nodes and written back into them.
 */
import { parseGraph, parseRecipe } from '../../effects'
import type { Recipe } from '../../engine'
import type { Canvas } from '../canvas/types'
import { single, type Branches } from '../flow/branches'
import { carried, readPositions } from '../flow/positions'
import type { Doc } from '../history'
import { branchesOf, canvasOf, placed, type Branched, type Ids, type Mark, type Marks, type Positions } from './branches'
import { behind, chainOf, chosenStyle, inStep, nodeOf, resultOf, rewritten } from './lens'

/** For a style that came with no record of where it is from. */
const unknown = (recipe: Recipe): Doc['source'] => ({ kind: 'opened', id: '', opened: { name: 'Canvas', recipe } })

/** What is known of every node, the chosen style's included. */
export function marksOf({ canvas, marks, source, strength, bypassed }: Doc): Marks {
  const chosen = canvas && chosenStyle(canvas.graph, canvas.chosen)
  return chosen === undefined ? (marks ?? {}) : { ...marks, [chosen]: { source, strength, bypassed } }
}

const views = new WeakMap<Doc, Branched | undefined>()

/** The document as branches, or nothing where its canvas holds more than branches can say. */
export function viewOf(doc: Doc): Branched | undefined {
  if (!views.has(doc)) {
    views.set(doc, doc.canvas ? branchesOf(doc.canvas, marksOf(doc), unknown) : { branches: single(doc), ids: {}, positions: {} })
  }
  return views.get(doc)
}

/** The document with the chosen style's settings taken from its nodes and from what is known of them. */
export function withCanvas(doc: Doc, canvas: Canvas, marks: Marks): Doc {
  const id = chosenStyle(canvas.graph, canvas.chosen)
  const chain = chainOf(canvas.graph, id)
  if (!chain) return { ...doc, canvas, marks }
  const { [id!]: mark = {} as Mark, ...rest } = marks
  const { source = unknown(chain.recipe), strength, bypassed } = mark
  return { ...doc, recipe: chain.recipe, source, strength, bypassed, canvas: { ...canvas, chosen: id! }, marks: rest }
}

/** Whether a canvas could be kept and opened again. */
function sound({ graph, positions }: Canvas): boolean {
  try {
    parseGraph(graph)
    readPositions(positions)
    return true
  } catch (error) {
    console.warn('The canvas is not changed to one that cannot be opened again', error)
    return false
  }
}

/**
 * The canvas that a change made, with the output and the loop lengths that go with it: a style
 * chosen outside the output's picture makes its own result the output.
 */
function followed(before: Canvas, next: Canvas): Canvas {
  let { graph } = next
  const chosen = nodeOf(graph, next.chosen)
  if (next.chosen !== before.chosen && chosen?.type === 'style' && graph.output !== undefined && !behind(graph, graph.output).has(chosen.id)) {
    graph = { ...graph, output: resultOf(graph, chosen.id) }
  }
  if (graph.nodes !== before.graph.nodes) graph = inStep(graph)
  return graph === next.graph ? next : { ...next, graph }
}

/** The document with another canvas, or with another of its styles chosen. */
export function onCanvas(doc: Doc, change: (canvas: Canvas) => Canvas): Doc {
  const made = doc.canvas ? { canvas: doc.canvas, marks: marksOf(doc) } : canvasOf(single(doc))
  const next = change(made.canvas)
  if (next === made.canvas || !sound(next)) return doc
  // What was known of a node goes with it, so that another of its name does not take it over.
  const held = new Set(next.graph.nodes.map(({ id }) => id))
  const marks = Object.fromEntries(Object.entries(made.marks).filter(([id]) => held.has(id)))
  return withCanvas(doc, followed(made.canvas, next), marks)
}

/** The document of branches, showing the selected one. */
export function showing(doc: Doc, branches: Branches, positions: Positions = {}, ids: Ids = {}): Doc {
  const made = canvasOf(branches, positions, ids)
  const { recipe, source, strength, bypassed } = branches.list.find(({ id }) => id === branches.selected)!
  const { [made.canvas.chosen!]: _, ...marks } = made.marks
  return { ...doc, recipe, source, strength, bypassed, canvas: made.canvas, marks }
}

/** With a change to the branches, as the Flow screen makes it. As it was where nothing changes. */
export function branchChanged(doc: Doc, update: (branches: Branches) => Branches): Doc {
  const view = viewOf(doc)
  if (!view) return doc
  const next = update(view.branches)
  if (next === view.branches) return doc
  const before = new Set([...view.branches.list, ...(view.branches.merges ?? [])].map(({ id }) => id))
  // A new branch or merge takes no place that one before it left behind.
  const own = Object.entries(view.positions).filter(([card]) => {
    const [, number] = /^(\d+):/.exec(card) ?? []
    return !number || before.has(Number(number))
  })
  const follow = <T,>(places: Readonly<Record<string, T>>) =>
    carried(places as unknown as Positions, view.branches, next) as unknown as Readonly<Record<string, T>>
  return showing(doc, next, follow(Object.fromEntries(own)), follow(view.ids))
}

/** With nodes moved; positions are under the cards of the Flow screen. */
export function movedCards(doc: Doc, update: (positions: Positions) => Positions): Doc {
  const view = viewOf(doc)
  if (!view) return doc
  const next = update(view.positions)
  if (JSON.stringify(next) === JSON.stringify(view.positions)) return doc
  const made = doc.canvas ? { canvas: doc.canvas, marks: doc.marks } : canvasOf(view.branches)
  return { ...doc, canvas: { ...made.canvas, positions: placed(next, view.ids) }, marks: doc.marks }
}

/**
 * The canvas saying the document's settings: what Studio changed is written into the nodes of the
 * chosen style. `before` is the document as it was, whose cards the places follow.
 */
export function written(doc: Doc, before: Doc): Doc {
  const { canvas, recipe } = doc
  if (!canvas) return doc
  const graph = rewritten(canvas.graph, chosenStyle(canvas.graph, canvas.chosen), recipe)
  if (graph === canvas.graph) return doc
  const next = { ...doc, canvas: { ...canvas, graph } }
  const was = viewOf(before)
  const now = viewOf(next)
  if (!was || !now || !before.canvas) return next
  const positions = carried(was.positions, was.branches, now.branches)
  return positions === was.positions ? next : { ...next, canvas: { ...next.canvas, positions: placed(positions, now.ids) } }
}

/** A recipe that shares the photo's development with the styles that are there. */
export function developedAs(recipe: Recipe, { canvas, recipe: now }: Doc): Recipe {
  if (!canvas || canvas.graph.nodes.filter((node) => node.type === 'style').length < 2) return recipe
  return parseRecipe({ ...recipe, adjust: now.adjust, faceDetail: now.faceDetail })
}
