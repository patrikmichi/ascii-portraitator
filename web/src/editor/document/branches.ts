/**
 * The looks of a saved form as a graph, and a graph that is one chain as the look it is.
 *
 * A card is a name such as `1:effect:grain`, under which saved forms keep a node's place. A style
 * or a merge is the node of the graph named by its number; any other card is the node of its own
 * name, unless `ids` names another. A position is kept under the node of its card, and under the
 * card's own name where no node stands for it.
 */
import { parseRecipe, registry } from '../../effects'
import { loopSeconds, secondsIn, type Graph, type GraphNode, type MergeInput, type PostStep, type Recipe } from '../../engine'
import { freeId } from '../canvas/edit'
import { placesOf } from '../canvas/layout'
import type { Canvas, Place } from '../canvas/types'
import type { Source } from '../history'
import { chainOf } from './lens'
import { outputs, shownOutput, single, treeOf, type Branches } from './old'

/** What Studio knows of a style or a merge and no node holds. */
export interface Mark {
  source?: Source | undefined
  strength?: { value: number; full: Readonly<Record<string, number>> } | undefined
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

/** The effects that are on and off, each where it is drawn. */
function withOff(post: readonly PostStep[], off: readonly PostStep[]): (PostStep & { off?: true })[] {
  const added = off.filter(({ id }) => !post.some((step) => step.id === id))
  const place = (of: string) => registry.post.findIndex((each) => each.id === of)
  const all: (PostStep & { off?: true })[] = [...post]
  for (const step of added) {
    const at = all.findIndex((each) => place(each.id) > place(step.id))
    all.splice(at < 0 ? all.length : at, 0, { ...step, off: true })
  }
  return all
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
  const affected = (number: number, from: string, post: readonly PostStep[], bypassed: readonly PostStep[] = []) =>
    withOff(post, bypassed).reduce(
      (input, { id, scope, params, off }) => add({ id: node(`${number}:effect:${id}`), type: 'effect', input, effect: id, scope, params, ...(off && { off }) }),
      from,
    )
  for (const { id, recipe, bypassed } of list) {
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
    ends.set(id, affected(id, lettered, post, bypassed))
  }
  const merges = new Set(outputs(branches).flatMap((id) => treeOf(branches, id)))
  for (const id of merges) {
    const merge = branches.merges?.find((each) => each.id === id)
    if (!merge) continue
    const { inputs, blend, opacity, mask, post, seed, bypassed } = merge
    const reads = mask?.source === 'light' || mask?.source === 'dark'
    const masked = mask && add({ id: node(`${id}:mask`), type: 'mask', ...(reads && { input: developed }), ...mask })
    const wired: MergeInput[] = [
      { from: ends.get(inputs[0])!, blend: 'normal', opacity: 1 },
      { from: ends.get(inputs[1])!, blend, opacity, ...(masked !== undefined && { mask: masked }) },
    ]
    ends.set(id, affected(id, add({ id: node(`${id}:merge`), type: 'merge', inputs: wired, seed }), post, bypassed))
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
  const marks = Object.fromEntries(branches.list.map(({ id, source, strength }) => [ids[`${id}:style:0`]!, { source, strength }]))
  return { canvas: { graph, positions: placed(positions, ids), chosen: ids[`${branches.selected}:style:0`]! }, marks, ids }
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

/** A canvas as the one look that it is. */
export interface Chained {
  recipe: Recipe
  /** The places under the names of the cards. */
  positions: Positions
}

/**
 * The canvas as one look over the photo, or nothing where it holds more: then only its graph says
 * all of it. A node that only its place would bring back is given the one it is shown at.
 */
export function chainSaved(canvas: Canvas): Chained | undefined {
  const { graph } = canvas
  const [style, ...others] = graph.nodes.filter((node) => node.type === 'style')
  const ends = graph.nodes.filter((node) => node.type === 'export')
  if (!style || others.length || ends.length > 1) return
  const chain = chainOf(graph, style.id)!
  const cards: Record<string, string> = { '1:style:0': style.id }
  const photo = graph.nodes.find((node) => node.type === 'photo')
  if (photo) cards.photo = photo.id
  if (chain.adjust) cards.adjust = chain.adjust.id
  if (ends[0]) cards['1:output'] = ends[0].id
  let texts = 0
  for (const each of chain.tail) cards[each.type === 'text' ? `1:text:${texts++}` : `1:effect:${each.effect}`] = each.id
  const ids = Object.fromEntries(Object.entries(cards).filter(([card, id]) => nodeFor(card, {}) !== id))
  // Only the recipe is compared: where the look is from is no part of the graph.
  const branches = single({ recipe: chain.recipe, source: { kind: 'look', id: '' }, bypassed: chain.off })
  const made = graphFor(branches, { ids, adjust: chain.adjust !== undefined, exports: new Set(ends.length ? [1] : []) }).graph
  if (canonical(made) !== canonical(graph)) return

  const usual = parseRecipe({ version: 1, style: chain.recipe.style })
  const same = (one: unknown, other: unknown) => JSON.stringify(one) === JSON.stringify(other)
  const plain = same([chain.recipe.adjust, chain.recipe.faceDetail], [usual.adjust, usual.faceDetail])
  // The export, and the adjustments where they are the usual ones, are brought back by their places alone.
  const lost = [cards['1:output'], plain ? cards.adjust : undefined].filter((id) => id !== undefined && !canvas.positions[id])
  const shown = lost.length ? placesOf(canvas) : canvas.positions
  const places = { ...canvas.positions, ...Object.fromEntries(lost.map((id) => [id!, shown[id!]!])) }
  const named = new Map(Object.entries(cards).map(([card, id]) => [id, card]))
  return { recipe: chain.recipe, positions: Object.fromEntries(Object.entries(places).map(([id, place]) => [named.get(id) ?? id, place])) }
}
