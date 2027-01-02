/**
 * What the editor's document holds of a graph: the canvas, and what Studio knows of its nodes
 * beside it. The document's `recipe`, `source`, `strength` and `bypassed` are those of the chosen
 * style, read from its nodes and written back into them.
 */
import { parseGraph, parseRecipe } from '../../effects'
import type { Recipe } from '../../engine'
import type { Canvas } from '../canvas/types'
import type { Doc } from '../history'
import { canvasOf, type Mark, type Marks, type Positions } from './branches'
import { readPositions, single, type Branches } from './old'
import { behind, chainOf, chosenStyle, inStep, nodeOf, resultOf, rewritten } from './lens'

/** For a style that came with no record of where it is from. */
const unknown = (recipe: Recipe): Doc['source'] => ({ kind: 'opened', id: '', opened: { name: 'Canvas', recipe } })

/** What is known of every node, the chosen style's included. */
export function marksOf({ canvas, marks, source, strength }: Doc): Marks {
  const chosen = canvas && chosenStyle(canvas.graph, canvas.chosen)
  return chosen === undefined ? (marks ?? {}) : { ...marks, [chosen]: { source, strength } }
}

/** The document with the chosen style's settings taken from its nodes and from what is known of them. */
export function withCanvas(doc: Doc, canvas: Canvas, marks: Marks): Doc {
  const id = chosenStyle(canvas.graph, canvas.chosen)
  const chain = chainOf(canvas.graph, id)
  if (!chain) return { ...doc, canvas, marks }
  const { [id!]: mark = {} as Mark, ...rest } = marks
  const { source = unknown(chain.recipe), strength } = mark
  const bypassed = chain.off.length ? chain.off : undefined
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

const shown = new WeakMap<Doc, { canvas: Canvas; marks: Marks }>()

/** The canvas of a document; of one recipe, the nodes that draw it. The same object for a document. */
export function canvasShown(doc: Doc): { canvas: Canvas; marks: Marks } {
  let made = shown.get(doc)
  if (!made) shown.set(doc, (made = doc.canvas ? { canvas: doc.canvas, marks: marksOf(doc) } : canvasOf(single(doc))))
  return made
}

/** The document with another canvas, or with another of its styles chosen. */
export function onCanvas(doc: Doc, change: (canvas: Canvas) => Canvas): Doc {
  const made = canvasShown(doc)
  const next = change(made.canvas)
  if (next === made.canvas || !sound(next)) return doc
  // What was known of a node goes with it, so that another of its name does not take it over.
  const held = new Set(next.graph.nodes.map(({ id }) => id))
  const marks = Object.fromEntries(Object.entries(made.marks).filter(([id]) => held.has(id)))
  return withCanvas(doc, followed(made.canvas, next), marks)
}

/** The document of branches, showing the selected one. */
export function showing(doc: Doc, branches: Branches, positions: Positions = {}): Doc {
  const made = canvasOf(branches, positions)
  const { recipe, source, strength, bypassed } = branches.list.find(({ id }) => id === branches.selected)!
  const { [made.canvas.chosen!]: _, ...marks } = made.marks
  return { ...doc, recipe, source, strength, bypassed, canvas: made.canvas, marks }
}

/** The canvas saying the document's settings: what Studio changed is written into the nodes of the chosen style. */
export function written(doc: Doc): Doc {
  const { canvas, recipe, bypassed = [] } = doc
  if (!canvas) return doc
  const graph = rewritten(canvas.graph, chosenStyle(canvas.graph, canvas.chosen), recipe, bypassed)
  return graph === canvas.graph ? doc : { ...doc, canvas: { ...canvas, graph } }
}

/** A recipe that shares the photo's development with the styles that are there. */
export function developedAs(recipe: Recipe, { canvas, recipe: now }: Doc): Recipe {
  if (!canvas || canvas.graph.nodes.filter((node) => node.type === 'style').length < 2) return recipe
  return parseRecipe({ ...recipe, adjust: now.adjust, faceDetail: now.faceDetail })
}
