/** A recipe of version 1 or 2 as a graph, which draws the same pixels. */
import type { Registry } from './effect'
import { mostNodes, type Graph, type GraphNode, type MergeInput } from './graph'
import { isMerged, secondsIn, sideRecipe, type AnyRecipe, type MergeMask } from './merge'
import { loopSeconds } from './motion'
import type { Recipe, Text } from './recipe'

/**
 * `recipe` is filled in, as its parser leaves it. The graph has a node for the photo, one for its
 * adjustments where they are not the usual, one for each style, merge and mask, and one for each
 * text and effect. The styles and merges keep the ids of a merged recipe's nodes.
 */
export function graphOf(recipe: AnyRecipe, registry: Registry, read: (input: unknown) => Recipe): Graph {
  const nodes: GraphNode[] = []
  const taken = new Set(isMerged(recipe) ? recipe.nodes.map(({ id }) => id) : [])
  const fresh = (name: string) => {
    let id = name
    for (let n = 2; taken.has(id); n++) id = `${name}-${n}`
    taken.add(id)
    return id
  }
  const add = (node: GraphNode) => {
    nodes.push(node)
    return node.id
  }

  const photo = add({ id: fresh('photo'), type: 'photo' })
  const usual = read({ version: 1, style: { id: registry.styles[0]!.id } })
  const { adjust, faceDetail } = recipe
  const developed =
    faceDetail === usual.faceDetail && JSON.stringify(adjust) === JSON.stringify(usual.adjust)
      ? photo
      : add({ id: fresh('adjust'), type: 'adjust', input: photo, adjust, faceDetail })

  const lettered = (input: string, texts: readonly Text[] = []) =>
    texts.reduce((from, text) => add({ id: fresh('text'), type: 'text', input: from, text }), input)
  const affected = (input: string, post: Recipe['post']) =>
    post.reduce((from, { id, scope, params }) => add({ id: fresh(id), type: 'effect', input: from, effect: id, scope, params }), input)
  /** The nodes of one recipe, and the id of the last. */
  const look = (one: Recipe, id: string) => {
    const { version: _, adjust: __, faceDetail: ___, post, texts, motion, ...settings } = one
    add({ id, type: 'style', input: developed, ...settings, ...(motion?.effects.length && { motion: motion.effects }) })
    return affected(lettered(id, texts), post)
  }

  let output: string
  if (!isMerged(recipe)) {
    output = look(recipe, fresh('style'))
  } else {
    /** Where the picture of each node of the recipe comes out of the graph. */
    const ends = new Map<string, string>()
    const masked = (mask: MergeMask) => {
      const reads = mask.source === 'light' || mask.source === 'dark'
      return add({ id: fresh('mask'), type: 'mask', ...(reads && { input: developed }), ...mask })
    }
    for (const node of recipe.nodes) {
      if (node.type === 'look') {
        ends.set(node.id, look(sideRecipe(recipe, node), node.id))
        continue
      }
      const { inputs, blend, opacity, mask, post, seed } = node
      const plain: MergeInput = { from: ends.get(inputs[0])!, blend: 'normal', opacity: 1 }
      const over: MergeInput = { from: ends.get(inputs[1])!, blend, opacity, ...(mask && { mask: masked(mask) }) }
      add({ id: node.id, type: 'merge', inputs: [plain, over], seed })
      ends.set(node.id, affected(node.id, post))
    }
    output = ends.get(recipe.nodes.at(-1)!.id)!
  }
  if (nodes.length > mostNodes) throw new Error(`This picture takes ${nodes.length} nodes, and a graph holds ${mostNodes} at most.`)
  const seconds = secondsIn(recipe)
  return { version: 3, ...(seconds !== loopSeconds.default && { seconds }), nodes, output }
}
