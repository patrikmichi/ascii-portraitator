/** Changes to a canvas as a whole: the graph, where its nodes stand, and which of them are chosen. */
import { graphOf } from '../../effects'
import { isGraph, outputOf, wiresOf, type Bitmap, type Graph, type GraphNode, type NodeOf, type Picturable } from '../../engine'
import type { Entry } from './catalog'
import { add, addGroup, connect, copy, freePort, full, insert, paste, portsOf, update, wiresInto, type Wire } from './edit'
import { styleFields } from './nodeRecipes'
import { boxesOf, cardWidth, freePlace, heightOf, placesOf, type Box } from './layout'
import type { Canvas, Place } from './types'

const nodesOf = (look: Picturable) => (isGraph(look) ? look : graphOf(look))

/** Whether a node's picture can be the one the editor shows. */
const shows = (node: GraphNode) => outputOf(node.type) === 'picture' || node.type === 'preview' || node.type === 'export'

const takersOf = (graph: Graph, id: string) => graph.nodes.filter((node) => wiresOf(node).some((wire) => wire.from === id && wire.type === 'picture'))

/** Whether a node draws from this one: a switch only from the input it is on. */
const draws = (node: GraphNode, from: string) => node.type !== 'switch' || node.inputs[node.on] === from

/** The last node that gives a picture and leads nowhere, one that was made of others if there is one. */
function end(graph: Graph): string | undefined {
  const ends = graph.nodes.filter((node) => shows(node) && !takersOf(graph, node.id).length)
  return (ends.findLast((node) => node.type !== 'photo' && node.type !== 'image') ?? ends.at(-1))?.id
}

/**
 * The canvas after a change: the output follows what is wired behind it, and the output and the
 * chosen style name nodes that are there.
 */
export function settled(before: Canvas, after: Canvas): Canvas {
  const { graph } = after
  let output = graph.nodes.find((node) => node.id === graph.output && shows(node))?.id
  if (output !== undefined && graph !== before.graph) {
    const had = new Set(wiresInto(before.graph).map(({ from, to }) => `${from}>${to}`))
    for (let next; (next = takersOf(graph, output!).find((node) => shows(node) && draws(node, output!) && !had.has(`${output}>${node.id}`))); ) output = next.id
  }
  output ??= end(graph)
  const isStyle = (id: string | undefined) => graph.nodes.some((node) => node.id === id && node.type === 'style')
  const chosen = isStyle(after.chosen) ? after.chosen : graph.nodes.find((node) => node.type === 'style')?.id
  const { output: _, ...rest } = graph
  const { chosen: __, ...canvas } = after
  return {
    ...canvas,
    graph: output === graph.output ? graph : { ...rest, ...(output !== undefined && { output }) },
    ...(chosen !== undefined && { chosen }),
  }
}

/** The canvas with another graph; nodes that stood keep their places, and new ones are laid out. */
export function withGraph(canvas: Canvas, graph: Graph, given: Readonly<Record<string, Place>> = {}): Canvas {
  const stood = placesOf(canvas)
  const ids = new Set(graph.nodes.map(({ id }) => id))
  const kept = Object.fromEntries(Object.entries({ ...stood, ...given }).filter(([id]) => ids.has(id)))
  return { ...canvas, graph, positions: placesOf({ graph, positions: kept }) }
}

export interface Added {
  canvas: Canvas
  /** The new nodes. */
  ids: string[]
}

/** Where an added node goes: on a wire, or wired to one end that was let go. */
export interface Target {
  at: Place
  /** The place was pointed at, so the first node stands there also over another. */
  exact?: boolean
  wire?: Wire | undefined
  from?: string | undefined
  into?: { to: string; port: string } | undefined
}

/** Where new nodes of a group stand beside one another. */
function spread(graph: Graph, ids: readonly string[], { at, exact }: Target, taken: readonly Box[]): Record<string, Place> {
  const places: Record<string, Place> = {}
  ids.forEach((id, i) => {
    if (i === 0 && exact) return void (places[id] = at)
    const height = heightOf(graph.nodes.find((node) => node.id === id))
    places[id] = freePlace({ x: at.x + i * (cardWidth + 60), y: at.y }, [...taken, ...boxesOf(graph, places)], height)
  })
  return places
}

/** What an entry of the Add menu puts on the canvas, or why it cannot. */
export function addEntry(canvas: Canvas, entry: Entry, target: Target): Added | string {
  const { graph } = canvas
  const taken = boxesOf(graph, placesOf(canvas))
  const done = (next: Graph, ids: string[]): Added => ({ canvas: withGraph(canvas, next, spread(next, ids, target, taken)), ids })

  if ('look' in entry) {
    const { wire, from, into } = target
    const group = addGroup(graph, nodesOf(entry.look.recipe), wire?.from ?? from)
    if (!group) return full(graph, 'style') ?? full(graph, 'photo') ?? 'This look does not fit the canvas.'
    let next = group.graph
    const out = wire ?? into
    if (out) next = connect(next, { from: group.end, to: out.to, port: out.port })
    return done(next, group.ids)
  }

  const refused = full(graph, entry.type)
  const made = add(graph, entry.type, entry.choice)
  if (!made.id) return refused!
  const { id } = made
  let next = made.graph
  const { wire, from, into } = target
  if (wire) next = insert(next, id, wire)
  else if (from !== undefined) {
    const type = outputOf(next.nodes.find((node) => node.id === from)!.type)!
    const port = freePort(next, id, type)
    if (port) next = connect(next, { from, to: id, port: port.id })
  } else if (into) next = connect(next, { from: id, to: into.to, port: into.port })
  return done(next, [id])
}

/** A style entry or a look let go over a style node gives it that style, and leaves its wires. */
export function restyle(canvas: Canvas, id: string, entry: Entry): Canvas | undefined {
  if ('look' in entry) {
    const styles = nodesOf(entry.look.recipe).nodes.filter((node) => node.type === 'style')
    if (styles.length !== 1) return
    const { id: _, type: __, input: ___, ...fields } = styles[0] as NodeOf<'style'>
    return { ...canvas, graph: update<'style'>(canvas.graph, id, fields) }
  }
  if (entry.type !== 'style') return
  const node = canvas.graph.nodes.find((each) => each.id === id) as NodeOf<'style'>
  return { ...canvas, graph: update<'style'>(canvas.graph, id, styleFields(entry.choice!.style!, node.color)) }
}

/** A look let go over a merge joins it as another input. */
export function joinMerge(canvas: Canvas, id: string, entry: Entry, at: Place): Added | string {
  const port = freePort(canvas.graph, id, 'picture')
  if (!port) return 'This merge has all the inputs it can have.'
  // Beside the merge, which it would cover where it was let go.
  const merge = placesOf(canvas)[id]!
  return addEntry(canvas, entry, { at: { x: merge.x - cardWidth - 60, y: at.y }, into: { to: id, port: port.id } })
}

/** What was copied: the nodes with the wires among them, and where they stood. */
export interface Clip {
  nodes: GraphNode[]
  places: Record<string, Place>
}

export function copied(canvas: Canvas, ids: readonly string[]): Clip {
  const nodes = copy(canvas.graph, ids)
  const places = placesOf(canvas)
  return { nodes, places: Object.fromEntries(nodes.map(({ id }) => [id, places[id]!])) }
}

export function pasted(canvas: Canvas, { nodes, places }: Clip): Added | string {
  const { graph, ids } = paste(canvas.graph, nodes)
  if (!ids.size) return full(canvas.graph, 'photo', nodes.length) ?? full(canvas.graph, 'style', nodes.filter((node) => node.type === 'style').length) ?? 'There is nothing to paste.'
  // Copies stand a step aside from what they were copied from and from the copies made before, and
  // keep how they stood to one another.
  const stood = Object.values(placesOf(canvas))
  const covers = (by: number) => Object.values(places).some(({ x, y }) => stood.some((at) => at.x === x + by && at.y === y + by))
  let by = 40
  while (covers(by)) by += 40
  const given = Object.fromEntries([...ids].map(([old, id]) => [id, { x: places[old]!.x + by, y: places[old]!.y + by }]))
  return { canvas: withGraph(canvas, graph, given), ids: [...ids.values()] }
}

/** Whether nothing is wired to or from a node, so that it can be dropped onto a wire. */
export const loose = (graph: Graph, id: string) => !wiresInto(graph).some(({ from, to }) => from === id || to === id) && portsOf(graph.nodes.find((node) => node.id === id)!).length > 0

export type Pictures = Readonly<Record<string, Bitmap>>

/** With an effect node switched off where it is on, and on where it is off. */
export const switched = (graph: Graph, id: string): Graph => ({
  ...graph,
  nodes: graph.nodes.map((node) => {
    if (node.id !== id || node.type !== 'effect') return node
    const { off, ...on } = node
    return off ? on : { ...node, off: true }
  }),
})
