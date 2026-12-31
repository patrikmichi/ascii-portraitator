/** What the document draws. */
import { recipeOf } from '../../effects'
import type { Graph, Picturable } from '../../engine'
import { shownPicture } from '../flow/merges'
import type { Doc } from '../history'
import { chainOf, chosenStyle } from './lens'
import { viewOf } from './state'

const drawn = new WeakMap<Graph, Picturable>()

/** Of a canvas that branches do not say: its output, or the end of the chosen style's chain without one. */
function ofGraph(graph: Graph, chosen: string | undefined): Picturable | undefined {
  const chain = graph.output === undefined ? chainOf(graph, chosenStyle(graph, chosen)) : undefined
  const output = graph.output ?? chain?.tail.at(-1)?.id ?? chain?.style.id
  if (output === undefined) return
  const shown = output === graph.output ? graph : { ...graph, output }
  if (!drawn.has(shown)) drawn.set(shown, recipeOf(shown) ?? shown)
  return drawn.get(shown)
}

export function pictureOfDoc(doc: Doc): Picturable {
  const view = viewOf(doc)
  if (view) return shownPicture({ recipe: doc.recipe, branches: view.branches })
  return ofGraph(doc.canvas!.graph, doc.canvas!.chosen) ?? doc.recipe
}
