/**
 * Branches and merges as a graph, and a graph as branches where it is made of nothing else. The
 * forms saved with branches open through the first; the Flow screen that draws branches goes
 * through both.
 *
 * A card is a node of that screen, known by names such as `2:effect:grain`. A style or a merge is
 * the node of the graph named by its number; any other card is the node of its own name, unless
 * `ids` names another. A position is kept under the node of its card, and under the card's own name
 * where no node stands for it.
 */
import { parseRecipe } from '../../effects'
import { loopSeconds, maxMerges, secondsIn, type Graph, type GraphNode, type MergeInput, type MergeMask, type NodeOf, type PostStep, type Recipe } from '../../engine'
import type { Canvas, Place } from '../canvas/types'
import { freeId } from '../canvas/edit'
import { mostBranches, type Branch, type Branches, type Merge } from '../flow/branches'
import { outputs, shownOutput, treeOf } from '../flow/merges'
import type { Source } from '../history'
import { chainOf, chosenStyle, follower, kept, nodeOf } from './lens'

/** What Studio knows of a style or a merge and no node holds. */
export interface Mark {
  source?: Source | undefined
  strength?: { value: number; full: Readonly<Record<string, number>> } | undefined
  bypassed?: readonly PostStep[] | undefined
}

export type Marks = Readonly<Record<string, Mark>>

export type Ids = Readonly<Record<string, string>>

export type Positions = Readonly<Record<string, Place>>

/** The node of the graph that a card stands for, where there is one. */
export function nodeFor(card: string, ids: Ids): string {
  const [, number] = /^(\d+):(?:style:0|merge)$/.exec(card) ?? []
  return ids[card] ?? number ?? card
}

interface Shape {
  ids: Ids
  /** Whether the adjustments have a node also where they are the usual ones. */
  adjust: boolean
  /** The outputs, by their numbers, that have an export node. */
  exports: ReadonlySet<number>
}

export function graphFor(branches: Branches, { ids, adjust: kept, exports }: Shape): { graph: Graph; ids: Ids } {
  const { list } = branches
  const nodes: GraphNode[] = []
  const add = (node: GraphNode) => {
    nodes.push(node)
    return node.id
  }
  /** The names given to cards, so that no two take the same one. */
  const taken = new Set(Object.values(ids))
  const made: Record<string, string> = { ...ids }
  const node = (card: string) => {
    if (made[card] !== undefined) return made[card]
    const id = freeId(taken, nodeFor(card, {}))
    taken.add(id)
    return (made[card] = id)
  }
  const photo = add({ id: node('photo'), type: 'photo' })
  const { adjust, faceDetail } = list[0]!.recipe
  const usual = parseRecipe({ version: 1, style: list[0]!.recipe.style })
  const developed =
    !kept && faceDetail === usual.faceDetail && JSON.stringify(adjust) === JSON.stringify(usual.adjust)
      ? photo
      : add({ id: node('adjust'), type: 'adjust', input: photo, adjust, faceDetail })

  /** The node that each branch or merge ends in. */
  const ends = new Map<number, string>()
  const affected = (number: number, from: string, post: readonly PostStep[]) =>
    post.reduce(
      (input, { id, scope, params }) => add({ id: node(`${number}:effect:${id}`), type: 'effect', input, effect: id, scope, params }),
      from,
    )
  for (const { id, recipe } of list) {
    const { version: _, adjust: __, faceDetail: ___, post, texts = [], motion, ...settings } = recipe
    const seconds = secondsIn(recipe)
    const style = add({
      id: node(`${id}:style:0`),
      type: 'style',
      input: developed,
      ...settings,
      ...(motion?.effects.length && { motion: motion.effects }),
      ...(seconds !== loopSeconds.default && { seconds }),
    })
    const lettered = texts.reduce((input, text, i) => add({ id: node(`${id}:text:${i}`), type: 'text', input, text }), style)
    ends.set(id, affected(id, lettered, post))
  }
  const merges = new Set(outputs(branches).flatMap((id) => treeOf(branches, id)))
  for (const id of merges) {
    const merge = branches.merges?.find((each) => each.id === id)
    if (!merge) continue
    const { inputs, blend, opacity, mask, post, seed } = merge
    const reads = mask?.source === 'light' || mask?.source === 'dark'
    const masked = mask && add({ id: node(`${id}:mask`), type: 'mask', ...(reads && { input: developed }), ...mask })
    const wired: MergeInput[] = [
      { from: ends.get(inputs[0])!, blend: 'normal', opacity: 1 },
      { from: ends.get(inputs[1])!, blend, opacity, ...(masked !== undefined && { mask: masked }) },
    ]
    ends.set(id, affected(id, add({ id: node(`${id}:merge`), type: 'merge', inputs: wired, seed }), post))
  }
  const shown = branches.merges ? shownOutput(branches) : branches.selected
  for (const id of outputs(branches)) {
    if (exports.has(id)) ends.set(id, add({ id: node(`${id}:output`), type: 'export', input: ends.get(id)! }))
  }
  // The merges stand in the order of their list, whichever was wired first.
  const order = (branches.merges ?? []).map(({ id }) => node(`${id}:merge`))
  const listed = order.map((id) => nodes.find((each) => each.id === id)!)
  const sorted = nodes.map((each) => (order.includes(each.id) ? listed.shift()! : each))
  return { graph: { version: 3, nodes: sorted, output: ends.get(shown)! }, ids: made }
}

/** The positions, saved under cards, under the nodes of those cards. */
export const placed = (positions: Positions, ids: Ids): Positions =>
  Object.fromEntries(Object.entries(positions).map(([card, place]) => [nodeFor(card, ids), place]))

/** The canvas of branches, with the places their cards have. */
export function canvasOf(branches: Branches, positions: Positions = {}, names: Ids = {}): { canvas: Canvas; marks: Marks; ids: Ids } {
  const tops = outputs(branches)
  const { graph, ids } = graphFor(branches, {
    ids: names,
    adjust: positions.adjust !== undefined,
    exports: new Set(tops.filter((id) => tops.length > 1 || positions[`${id}:output`])),
  })
  const marks = Object.fromEntries([
    ...branches.list.map(({ id, source, strength, bypassed }) => [ids[`${id}:style:0`]!, { source, strength, bypassed }]),
    ...(branches.merges ?? []).map(({ id, bypassed }) => [ids[`${id}:merge`]!, { bypassed }]),
  ])
  return { canvas: { graph, positions: placed(positions, ids), chosen: ids[`${branches.selected}:style:0`]! }, marks, ids }
}

export interface Branched {
  branches: Branches
  ids: Ids
  /** The positions under the cards they belong to. */
  positions: Positions
}

/** A graph written one way, whether a style's loop length is its own or the graph's. */
function canonical({ nodes, output, seconds = loopSeconds.default }: Graph): string {
  const timed = nodes.map((node) => {
    if (node.type !== 'style') return node
    const { seconds: own = seconds, ...rest } = node
    return { ...rest, ...(own !== loopSeconds.default && { seconds: own }) }
  })
  // With no style, the loop is the graph's alone.
  const loop = nodes.some((node) => node.type === 'style') ? undefined : seconds
  return JSON.stringify([loop, output, timed.map((node) => JSON.stringify(node, Object.keys(flat(node)).sort())).sort()])
}

/** Every key of a value and of what it holds, which a stable writing of it lists. */
function flat(value: unknown, keys: Record<string, true> = {}): Record<string, true> {
  if (typeof value !== 'object' || value === null) return keys
  for (const [key, held] of Object.entries(value)) {
    if (!Array.isArray(value)) keys[key] = true
    flat(held, keys)
  }
  return keys
}

/**
 * The canvas as branches and merges, or nothing where it holds what they cannot say: then no
 * change made to branches would keep all of it.
 */
export function branchesOf({ graph, positions, chosen }: Canvas, marks: Marks, source: (recipe: Recipe) => Source): Branched | undefined {
  const styles = graph.nodes.filter((node) => node.type === 'style')
  const merges = graph.nodes.filter((node) => node.type === 'merge')
  const selected = chosenStyle(graph, chosen)
  if (!selected || styles.length > mostBranches || merges.length > maxMerges) return
  const all = [...styles, ...merges]
  const counted = all.every(({ id }) => /^[1-9]\d{0,5}$/.test(id))
  const numbers = new Map(all.map(({ id }, i) => [id, counted ? Number(id) : i + 1]))
  const ids: Record<string, string> = {}
  const named = (card: string, id: string) => {
    if (nodeFor(card, {}) !== id) ids[card] = id
  }
  /** The number of the branch or merge that each node ends. */
  const ends = new Map<string, number>()
  const list: Branch[] = []
  let adjust = false
  for (const { id } of styles) {
    const number = numbers.get(id)!
    const chain = chainOf(graph, id)!
    named(`${number}:style:0`, id)
    if (chain.adjust) {
      named('adjust', chain.adjust.id)
      adjust = true
    }
    let texts = 0
    for (const each of chain.tail) named(each.type === 'text' ? `${number}:text:${texts++}` : `${number}:effect:${each.effect}`, each.id)
    ends.set(chain.tail.at(-1)?.id ?? id, number)
    const mark = marks[id]
    // The same object while it says the same, so that its nodes are not drawn again.
    list.push(
      kept<Branch>({
        id: number,
        recipe: chain.recipe,
        source: mark?.source ?? source(chain.recipe),
        ...(mark?.strength && { strength: mark.strength }),
        ...(mark?.bypassed?.length && { bypassed: mark.bypassed }),
      }),
    )
  }
  const joined: Merge[] = []
  // A merge may take one listed after it: each is read after what it takes in.
  const ready: NodeOf<'merge'>[] = []
  const waiting = new Set<string>()
  const byId = new Map(graph.nodes.map((node) => [node.id, node]))
  const visit = (id: string | undefined) => {
    const node = byId.get(id ?? '')
    if (node?.type === 'effect') return visit(node.input)
    if (node?.type !== 'merge' || waiting.has(node.id)) return
    waiting.add(node.id)
    node.inputs.forEach(({ from }) => visit(from))
    ready.push(node)
  }
  merges.forEach(({ id }) => visit(id))
  for (const node of ready) {
    const number = numbers.get(node.id)!
    const [first, second] = node.inputs
    const inputs = [ends.get(first?.from ?? ''), ends.get(second?.from ?? '')]
    if (node.inputs.length !== 2 || inputs[0] === undefined || inputs[1] === undefined || inputs[0] === inputs[1]) return
    let mask: MergeMask | undefined
    if (second!.mask !== undefined) {
      const held = nodeOf(graph, second!.mask) as NodeOf<'mask'>
      const { id, type: _, input: __, ...settings } = held
      mask = settings
      named(`${number}:mask`, id)
    }
    const post: PostStep[] = []
    let end = node.id
    for (let next = follower(graph, end); next?.type === 'effect'; next = follower(graph, end)) {
      post.push({ id: next.effect, scope: next.scope, params: next.params })
      named(`${number}:effect:${next.effect}`, next.id)
      end = next.id
    }
    named(`${number}:merge`, node.id)
    ends.set(end, number)
    const off = marks[node.id]?.bypassed
    joined.push(kept<Merge>({
      id: number,
      inputs: [inputs[0], inputs[1]],
      blend: second!.blend,
      opacity: second!.opacity,
      ...(mask && { mask }),
      post,
      seed: node.seed,
      ...(off?.length && { bypassed: off }),
    }))
  }
  // The list stands as the graph has the merges.
  const listed = merges.map(({ id }) => joined.find((merge) => merge.id === numbers.get(id))!)
  const exports = new Set<number>()
  for (const node of graph.nodes) {
    if (node.type !== 'export') continue
    const number = ends.get(node.input ?? '')
    if (number === undefined || exports.has(number)) return
    exports.add(number)
    named(`${number}:output`, node.id)
    ends.set(node.id, number)
  }
  const branches: Branches = {
    list,
    selected: numbers.get(selected)!,
    ...(listed.length && { merges: listed, output: ends.get(graph.output ?? '') }),
  }
  const tops = outputs(branches)
  if ([...exports].some((id) => !tops.includes(id))) return
  if (canonical(graphFor(branches, { ids, adjust, exports }).graph) !== canonical(graph)) return
  const cards = new Map<string, string>(Object.entries(ids).map(([card, id]) => [id, card]))
  for (const [id, number] of numbers) if (!cards.has(id)) cards.set(id, styles.some((node) => node.id === id) ? `${number}:style:0` : `${number}:merge`)
  return { branches, ids, positions: Object.fromEntries(Object.entries(positions).map(([id, place]) => [cards.get(id) ?? id, place])) }
}

