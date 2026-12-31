/**
 * One style of a graph as Studio edits it: the style node with the adjustments before it and the
 * texts and effects behind it, read as the recipe that they are. A change to that recipe is
 * written back into those nodes, and every other node stays as it is.
 */
import { parseRecipe, recipeOf } from '../../effects'
import { isMerged, longestId, loopOf, loopSeconds, secondsIn, type Graph, type GraphNode, type NodeOf, type PostStep, type Recipe } from '../../engine'
import { connect, freeId, idsOf, portsOf, wiresInto } from '../canvas/edit'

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

/** The nodes that a node's picture is wired from, its own picture wires only; of a switch, the one that is on. */
function sources(node: GraphNode): string[] {
  if (node.type === 'switch') return node.inputs[node.on] === null ? [] : [node.inputs[node.on]!]
  return portsOf(node).flatMap(({ type, from }) => (type === 'picture' && from !== undefined ? [from] : []))
}

/** A node and all that its picture is made of. */
export function behind(graph: Graph, id: string): Set<string> {
  const seen = new Set<string>()
  const visit = (each: string) => {
    const node = nodeOf(graph, each)
    if (!node || seen.has(each)) return
    seen.add(each)
    sources(node).forEach(visit)
  }
  visit(id)
  return seen
}

/**
 * The node whose picture is what a style comes out as: the last that it leads to, an export among
 * several.
 */
export function resultOf(graph: Graph, id: string): string {
  const reached = graph.nodes.filter((node) => node.type !== 'compare' && node.type !== 'mask' && behind(graph, node.id).has(id))
  const taken = new Set(reached.flatMap(sources))
  const ends = reached.filter((node) => !taken.has(node.id))
  return (ends.find((node) => node.type === 'export') ?? ends[0])?.id ?? id
}

/** The styles whose pictures are brought together somewhere with that of `id`, itself included. */
function together(graph: Graph, id: string): Set<string> {
  const styles = graph.nodes.filter((node) => node.type === 'style').map((node) => node.id)
  const group = new Set([id])
  const reached = graph.nodes.filter((node) => node.type !== 'compare').map((node) => styles.filter((style) => behind(graph, node.id).has(style)))
  for (let size = 0; size < group.size; ) {
    size = group.size
    for (const made of reached) if (made.some((style) => group.has(style))) for (const style of made) group.add(style)
  }
  return group
}

/** With one loop length for the picture that the style `id` is part of. */
export function retimed(graph: Graph, id: string, seconds: number): Graph {
  const group = together(graph, id)
  const usual = graph.seconds ?? loopSeconds.default
  let changed = false
  const nodes = graph.nodes.map((node) => {
    if (node.type !== 'style' || !group.has(node.id) || (node.seconds ?? usual) === seconds) return node
    changed = true
    const { seconds: _, ...rest } = node
    return { ...rest, ...(seconds !== usual && { seconds }) }
  })
  return changed ? { ...graph, nodes } : graph
}

/** With each picture that brings styles together in one loop length: the shown one's, or else its first style's. */
export function inStep(graph: Graph): Graph {
  const shown = graph.output === undefined ? new Set<string>() : behind(graph, graph.output)
  const styles = graph.nodes.filter((node) => node.type === 'style')
  return [...styles].sort((a, b) => Number(shown.has(b.id)) - Number(shown.has(a.id))).reduce((now, { id }) => {
    const group = together(now, id)
    const first = group.has(id) && shown.has(id) ? loopOf(now) : ((nodeOf(now, id) as NodeOf<'style'>).seconds ?? now.seconds ?? loopSeconds.default)
    return retimed(now, id, first)
  }, graph)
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
  // What lies behind the output is no part of the picture.
  for (let next = follower(graph, style.id); next && graph.output !== (tail.at(-1) ?? style).id; next = follower(graph, next.id)) {
    const longer = said(graph, [...head, ...tail, next])
    if (!longer) break
    tail.push(next)
    recipe = longer
  }
  return { style, adjust, tail, recipe }
}

/**
 * The style that Studio edits: the chosen one where the output's picture is made of it, or else
 * the first that it is made of. None where no style is part of that picture.
 */
export function chosenStyle(graph: Graph, chosen: string | undefined): string | undefined {
  const shown = graph.output === undefined ? undefined : behind(graph, graph.output)
  const styles = graph.nodes.filter((node) => node.type === 'style' && (!shown || shown.has(node.id)))
  return styles.some(({ id }) => id === chosen) ? chosen : styles[0]?.id
}

const same = (one: unknown, other: unknown) => JSON.stringify(one) === JSON.stringify(other)

/** The recipe's settings that a style node holds. */
function styleNode({ id, input, seconds }: NodeOf<'style'>, recipe: Recipe): NodeOf<'style'> {
  const { version: _, adjust: __, faceDetail: ___, post: ____, texts: _____, motion, ...settings } = recipe
  return {
    id,
    type: 'style',
    ...(input !== undefined && { input }),
    ...settings,
    ...(motion?.effects.length && { motion: motion.effects }),
    ...(seconds !== undefined && { seconds }),
  }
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
    // Cut short of the longest a name may be, with room for the number that tells two apart.
    const id = freeId(taken, name.slice(0, longestId - 4))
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
    nodes: graph.nodes.map((node) => (node.id === style.id ? styleNode(style, next) : node)),
  }
  if (!same([old.adjust, old.faceDetail], [next.adjust, next.faceDetail])) {
    if (!adjust) made = developed(made, nodeOf(made, style.id) as NodeOf<'style'>, next)
    else {
      made = { ...made, nodes: made.nodes.map((node) => (node.id === adjust.id ? { ...adjust, adjust: next.adjust, faceDetail: next.faceDetail } : node)) }
    }
  }
  if (!same([old.texts ?? [], old.post], [next.texts ?? [], next.post])) made = retailed(made, chain, tailFor(made, chain, next))
  if (secondsIn(old) !== secondsIn(next)) made = retimed(made, style.id, secondsIn(next))
  return made
}

