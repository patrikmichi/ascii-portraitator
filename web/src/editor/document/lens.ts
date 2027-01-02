/**
 * One style of a graph as Studio edits it: the style node with the adjustments before it and the
 * texts and effects behind it, read as the recipe that they are. A change to that recipe is
 * written back into those nodes, and every other node stays as it is.
 */
import { parseRecipe, recipeOf, registry } from '../../effects'
import { isMerged, loopOf, loopSeconds, secondsIn, type Graph, type GraphNode, type NodeOf, type PostStep, type Recipe } from '../../engine'
import { connect, freeId, idsOf, portsOf, wiresInto } from '../canvas/edit'

export type Tail = NodeOf<'text'> | NodeOf<'effect'>

export interface Chain {
  style: NodeOf<'style'>
  /** The adjust node that the style takes its picture from, if it takes it from one. */
  adjust: NodeOf<'adjust'> | undefined
  /** The texts and effects behind the style that are part of its drawing, in the order of the wires. */
  tail: readonly Tail[]
  recipe: Recipe
  /** The effects of the tail that are switched off, which the recipe does not hold. */
  off: readonly PostStep[]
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
  const byId = new Map(graph.nodes.map((node) => [node.id, node]))
  const seen = new Set<string>()
  const visit = (each: string) => {
    const node = byId.get(each)
    if (!node || seen.has(each)) return
    seen.add(each)
    sources(node).forEach(visit)
  }
  visit(id)
  return seen
}

/** Which styles each node's picture is made of, as a bit for each in the order of the nodes. */
function stylesBehind(graph: Graph): (id: string) => number {
  const byId = new Map(graph.nodes.map((node) => [node.id, node]))
  const made = new Map<string, number>()
  let styles = 0
  for (const node of graph.nodes) if (node.type === 'style') made.set(node.id, 1 << styles++)
  const seen = new Set<string>()
  const visit = (id: string): number => {
    const node = byId.get(id)
    if (node && !seen.has(id)) {
      seen.add(id)
      made.set(id, sources(node).reduce((all, from) => all | visit(from), made.get(id) ?? 0))
    }
    return made.get(id) ?? 0
  }
  return visit
}

/** The styles, in groups of those whose pictures are brought together somewhere, through any others. */
function groups(graph: Graph): NodeOf<'style'>[][] {
  const made = stylesBehind(graph)
  const styles = graph.nodes.filter((node) => node.type === 'style')
  let found = styles.map((_, i) => 1 << i)
  for (const node of graph.nodes) {
    const bits = node.type === 'compare' ? 0 : made(node.id)
    const met = found.filter((group) => group & bits)
    if (met.length > 1) found = [...found.filter((group) => !(group & bits)), met.reduce((all, group) => all | group)]
  }
  return found.map((group) => styles.filter((_, i) => group & (1 << i)))
}

/**
 * The node whose picture is what a style comes out as: the last that it leads to, an export among
 * several.
 */
export function resultOf(graph: Graph, id: string): string {
  const made = stylesBehind(graph)
  const bit = 1 << graph.nodes.filter((node) => node.type === 'style').findIndex((style) => style.id === id)
  const reached = graph.nodes.filter((node) => node.type !== 'compare' && node.type !== 'mask' && made(node.id) & bit)
  const taken = new Set(reached.flatMap(sources))
  const ends = reached.filter((node) => !taken.has(node.id))
  return (ends.find((node) => node.type === 'export') ?? ends[0])?.id ?? id
}

/** With a loop length for each style that `lengths` names. */
function lasting(graph: Graph, lengths: ReadonlyMap<string, number>): Graph {
  const usual = graph.seconds ?? loopSeconds.default
  let changed = false
  const nodes = graph.nodes.map((node) => {
    if (node.type !== 'style') return node
    const seconds = lengths.get(node.id)
    if (seconds === undefined || (node.seconds ?? usual) === seconds) return node
    changed = true
    const { seconds: _, ...rest } = node
    return { ...rest, ...(seconds !== usual && { seconds }) }
  })
  return changed ? { ...graph, nodes } : graph
}

/** With one loop length for the picture that the style `id` is part of. */
export function retimed(graph: Graph, id: string, seconds: number): Graph {
  const group = groups(graph).find((each) => each.some((style) => style.id === id)) ?? []
  return lasting(graph, new Map(group.map((style) => [style.id, seconds])))
}

/**
 * With each picture that brings styles together in one loop length, which is the one it is drawn
 * with: as the output where it holds that, or as its own result.
 */
export function inStep(graph: Graph): Graph {
  const usual = graph.seconds ?? loopSeconds.default
  const length = ({ seconds = usual }: NodeOf<'style'>) => seconds
  const styles = graph.nodes.filter((node) => node.type === 'style')
  if (styles.every((style) => length(style) === length(styles[0]!))) return graph
  const shown = graph.output === undefined ? new Set<string>() : behind(graph, graph.output)
  const lengths = new Map<string, number>()
  for (const group of groups(graph)) {
    const first = group[0]!
    if (group.every((style) => length(style) === length(first))) continue
    // Without an output, a picture is drawn from its first style on.
    const output = group.some((style) => shown.has(style.id)) ? graph.output : graph.output === undefined ? undefined : resultOf(graph, first.id)
    const seconds = output === undefined ? length(first) : loopOf({ ...graph, output })
    for (const style of group) lengths.set(style.id, seconds)
  }
  return lasting(graph, lengths)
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
  return { style, adjust, tail, recipe, off: offOf(tail, recipe) }
}

/** An effect both on and off counts as on. */
function offOf(tail: readonly Tail[], { post }: Recipe): readonly PostStep[] {
  const held = new Set(post.map(({ id }) => id))
  return tail.flatMap((node) => {
    if (node.type !== 'effect' || !node.off || held.has(node.effect)) return []
    held.add(node.effect)
    return [{ id: node.effect, scope: node.scope, params: node.params }]
  })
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
function tailFor(graph: Graph, { style, tail }: Chain, { texts = [], post }: Recipe, off: readonly PostStep[]): Tail[] {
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
  const effectOf = ({ id: effect, scope, params }: PostStep, switched: boolean): Tail => {
    const nodes = tail.filter((node) => node.type === 'effect' && node.effect === effect)
    // The node that was switched as it is now, where there are several of one effect.
    const old = nodes.find((node) => node.type === 'effect' && !node.off === !switched) ?? nodes[0]
    return { id: old?.id ?? named(`${style.id}:effect:${effect}`), type: 'effect', effect, scope, params, ...(switched && { off: true as const }) }
  }
  const effects = post.map((step) => effectOf(step, false))
  // One that is off stands where it would be drawn, were it on.
  const place = (effect: string) => registry.post.findIndex((each) => each.id === effect)
  for (const step of off.filter(({ id }) => !post.some((on) => on.id === id))) {
    const at = effects.findIndex((node) => node.type === 'effect' && place(node.effect) > place(step.id))
    effects.splice(at < 0 ? effects.length : at, 0, effectOf(step, true))
  }
  return [...texts.map((text, i): Tail => ({ id: found[i] ?? free.shift()?.id ?? named(`${style.id}:text:${i}`), type: 'text', text })), ...effects]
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

/**
 * The graph with the chain of a style saying `recipe`, and `off` of its effects switched off;
 * itself where the chain says it already.
 */
export function rewritten(graph: Graph, id: string | undefined, recipe: Recipe, off?: readonly PostStep[]): Graph {
  const chain = chainOf(graph, id)
  if (!chain) return graph
  const old = chain.recipe
  const next = parseRecipe(recipe)
  const switched = off ?? chain.off
  const toggled = !same(chain.off, switched)
  if (same(old, next) && !toggled) return graph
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
  if (toggled || !same([old.texts ?? [], old.post], [next.texts ?? [], next.post])) made = retailed(made, chain, tailFor(made, chain, next, switched))
  if (secondsIn(old) !== secondsIn(next)) made = retimed(made, style.id, secondsIn(next))
  return made
}

