/**
 * One style of a graph as Studio edits it: the style node with the adjustments before it and the
 * texts and effects behind it, read as the recipe that they are. A change to that recipe is
 * written back into those nodes, and every other node stays as it is.
 */
import { parseRecipe, recipeOf } from '../../effects'
import { isMerged, loopSeconds, secondsIn, type Graph, type GraphNode, type NodeOf, type PostStep, type Recipe } from '../../engine'
import { connect, freeId, idsOf, wiresInto } from '../canvas/edit'

export type Tail = NodeOf<'text'> | NodeOf<'effect'>

export interface Chain {
  style: NodeOf<'style'>
  /** The adjust node that the style takes its picture from, if it takes it from one. */
  adjust: NodeOf<'adjust'> | undefined
  /** The texts and effects behind the style that are part of its drawing, in the order of the wires. */
  tail: readonly Tail[]
  recipe: Recipe
}

const held = new Map<string, unknown>()

/**
 * The same object for a value that says the same, so that what is drawn of a graph is not drawn
 * again when the graph is read again.
 */
export function kept<T>(value: T): T {
  const key = JSON.stringify(value)
  const found = held.get(key) as T | undefined
  held.delete(key)
  held.set(key, found ?? value)
  if (held.size > 256) held.delete(held.keys().next().value!)
  return found ?? value
}

/** Effect steps from outside, checked as a recipe's are. */
export const readSteps = (steps: unknown): readonly PostStep[] => parseRecipe({ version: 1, style: { id: 'ascii' }, post: steps }).post

export const nodeOf = (graph: Graph, id: string | undefined): GraphNode | undefined => graph.nodes.find((node) => node.id === id)

/** The recipe of nodes wired one after another over the photo, when one recipe says them. */
function said(graph: Graph, row: readonly GraphNode[]): Recipe | undefined {
  const photo = freeId(new Set(row.map(({ id }) => id)), 'photo')
  const nodes = row.map((node, i) => ({ ...node, input: i ? row[i - 1]!.id : photo }) as GraphNode)
  try {
    const picture = recipeOf({ ...graph, nodes: [{ id: photo, type: 'photo' }, ...nodes], output: row.at(-1)!.id })
    return picture && !isMerged(picture) ? kept(picture) : undefined
  } catch {
    // More texts than a recipe holds, for one.
    return
  }
}

/** The one node that takes the picture of `id` as its only input, where it is a text or an effect. */
export function follower(graph: Graph, id: string): Tail | undefined {
  const takers = wiresInto(graph).filter(({ from }) => from === id)
  const next = takers.length === 1 ? nodeOf(graph, takers[0]!.to) : undefined
  return next?.type === 'text' || next?.type === 'effect' ? next : undefined
}

export function chainOf(graph: Graph, id: string | undefined): Chain | undefined {
  const style = nodeOf(graph, id)
  if (style?.type !== 'style') return
  const before = nodeOf(graph, style.input)
  const adjust = before?.type === 'adjust' ? before : undefined
  const head = adjust ? [adjust, style] : [style]
  const tail: Tail[] = []
  let recipe = said(graph, head)!
  for (let next = follower(graph, style.id); next; next = follower(graph, next.id)) {
    const longer = said(graph, [...head, ...tail, next])
    if (!longer) break
    tail.push(next)
    recipe = longer
  }
  return { style, adjust, tail, recipe }
}

/** The style that Studio edits: the chosen one, or the first where none is chosen. */
export const chosenStyle = (graph: Graph, chosen: string | undefined): string | undefined =>
  nodeOf(graph, chosen)?.type === 'style' ? chosen : graph.nodes.find((node) => node.type === 'style')?.id

const same = (one: unknown, other: unknown) => JSON.stringify(one) === JSON.stringify(other)

/** The recipe's settings that a style node holds. */
function styleNode(id: string, input: string | undefined, recipe: Recipe): NodeOf<'style'> {
  const { version: _, adjust: __, faceDetail: ___, post: ____, texts: _____, motion, ...settings } = recipe
  return { id, type: 'style', ...(input !== undefined && { input }), ...settings, ...(motion?.effects.length && { motion: motion.effects }) }
}

/** Adjustments of their own, which every style and mask reading the same photo gets with this one. */
function developed(graph: Graph, style: NodeOf<'style'>, { adjust, faceDetail }: Recipe): Graph {
  const id = freeId(idsOf(graph), 'adjust')
  const base = style.input
  const shared = nodeOf(graph, base)?.type === 'photo'
  const node: GraphNode = { id, type: 'adjust', ...(base !== undefined && { input: base }), adjust, faceDetail }
  return {
    ...graph,
    nodes: [
      ...graph.nodes.flatMap((each) => {
        const reads = each.id === style.id || (shared && (each.type === 'style' || each.type === 'mask') && each.input === base)
        const wired = reads ? ({ ...each, input: id } as GraphNode) : each
        return each.id === style.id ? [node, wired] : [wired]
      }),
    ],
  }
}

/** The texts and effects of the recipe as nodes, those there were keeping their names. */
function tailFor(graph: Graph, { style, tail }: Chain, { texts = [], post }: Recipe): Tail[] {
  const taken = idsOf(graph)
  const named = (name: string) => {
    const id = freeId(taken, name)
    taken.add(id)
    return id
  }
  const lettered = tail.filter((node) => node.type === 'text')
  // A text keeps its node when one before it is deleted or they change their order.
  const free = [...lettered]
  const found = texts.map((text) => {
    const at = free.findIndex((node) => same(node.text, text))
    return at < 0 ? undefined : free.splice(at, 1)[0]!.id
  })
  return [
    ...texts.map((text, i): Tail => ({ id: found[i] ?? free.shift()?.id ?? named(`${style.id}:text:${i}`), type: 'text', text })),
    ...post.map(({ id: effect, scope, params }): Tail => {
      const old = tail.find((node) => node.type === 'effect' && node.effect === effect)
      return { id: old?.id ?? named(`${style.id}:effect:${effect}`), type: 'effect', effect, scope, params }
    }),
  ]
}

/** With the tail in place of the one the chain had. What took the old end's picture takes the new one's. */
function retailed(graph: Graph, { style, tail }: Chain, next: readonly Tail[]): Graph {
  const gone = new Set<string>(tail.map(({ id }) => id))
  const end = tail.at(-1)?.id ?? style.id
  const last = next.at(-1)?.id ?? style.id
  const takers = wiresInto(graph).filter(({ from, to }) => from === end && !gone.has(to))
  const wired = next.map((node, i) => ({ ...node, input: i ? next[i - 1]!.id : style.id }))
  const made: Graph = {
    ...graph,
    nodes: graph.nodes.filter(({ id }) => !gone.has(id)).flatMap((node) => (node.id === style.id ? [node, ...wired] : [node])),
    ...(graph.output === end && { output: last }),
  }
  return takers.reduce((now, { to, port }) => connect(now, { from: last, to, port }), made)
}

/** The graph with the chain of a style saying `recipe`; itself where the chain says it already. */
export function rewritten(graph: Graph, id: string | undefined, recipe: Recipe): Graph {
  const chain = chainOf(graph, id)
  if (!chain) return graph
  const old = chain.recipe
  const next = parseRecipe(recipe)
  if (same(old, next)) return graph
  const { style, adjust } = chain
  let made: Graph = {
    ...graph,
    nodes: graph.nodes.map((node) => (node.id === style.id ? styleNode(style.id, style.input, next) : node)),
  }
  if (!same([old.adjust, old.faceDetail], [next.adjust, next.faceDetail])) {
    if (!adjust) made = developed(made, nodeOf(made, style.id) as NodeOf<'style'>, next)
    else {
      made = { ...made, nodes: made.nodes.map((node) => (node.id === adjust.id ? { ...adjust, adjust: next.adjust, faceDetail: next.faceDetail } : node)) }
    }
  }
  if (!same([old.texts ?? [], old.post], [next.texts ?? [], next.post])) made = retailed(made, chain, tailFor(made, chain, next))
  if (secondsIn(old) !== secondsIn(next)) {
    const { seconds: _, ...rest } = made
    const seconds = secondsIn(next)
    made = { ...rest, ...(seconds !== loopSeconds.default && { seconds }) }
  }
  return made
}

