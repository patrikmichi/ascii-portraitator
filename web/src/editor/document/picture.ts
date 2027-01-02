/** What the document draws. */
import { recipeOf } from '../../effects'
import { RecipeError, type Graph, type Picturable } from '../../engine'
import type { Doc } from '../history'
import { behind, chainOf, chosenStyle } from './lens'

/** A picture, or in words for whoever builds the canvas what it lacks to give one. */
export type Drawn = { picture: Picturable; missing?: never } | { picture?: never; missing: string }

const drawn = new WeakMap<Graph, Drawn>()

function draw(graph: Graph): Drawn {
  try {
    return { picture: recipeOf(graph) ?? graph }
  } catch (error) {
    if (!(error instanceof RecipeError)) throw error
    const [, at] = /^nodes\[(\d+)\]/.exec(error.field) ?? []
    const problem = error.message.slice(error.field.length + 2).replace(/^need /, 'needs ')
    return { missing: at === undefined ? 'Choose the picture to draw.' : `The ${graph.nodes[Number(at)]!.type} node ${problem}.` }
  }
}

/** The picture that the node `output` of a canvas gives. */
export function drawnAt(graph: Graph, output: string): Drawn {
  const shown = output === graph.output ? graph : { ...graph, output }
  if (!drawn.has(shown)) drawn.set(shown, draw(shown))
  return drawn.get(shown)!
}

/** The names of the pictures that image nodes put into the picture of the node `output`. */
export function picturesBehind(graph: Graph, output: string): string[] {
  const feeding = behind(graph, output)
  return graph.nodes.flatMap((node) => (node.type === 'image' && node.picture !== undefined && feeding.has(node.id) ? [node.picture] : []))
}

/** Of a canvas that branches do not say: its output, or the end of the chosen style's chain without one. */
function ofGraph(graph: Graph, chosen: string | undefined): Drawn {
  const chain = graph.output === undefined ? chainOf(graph, chosenStyle(graph, chosen)) : undefined
  const output = graph.output ?? chain?.tail.at(-1)?.id ?? chain?.style.id
  if (output === undefined) return { missing: 'Choose the picture to draw.' }
  return drawnAt(graph, output)
}

function drawnOf(doc: Doc): Drawn {
  return doc.canvas ? ofGraph(doc.canvas.graph, doc.canvas.chosen) : { picture: doc.recipe }
}

/** Why the document gives no picture, if it gives none. */
export const missingIn = (doc: Doc): string | undefined => drawnOf(doc).missing

/** The picture of the document; the chosen style's recipe where it gives none. */
export const pictureOfDoc = (doc: Doc): Picturable => drawnOf(doc).picture ?? doc.recipe
