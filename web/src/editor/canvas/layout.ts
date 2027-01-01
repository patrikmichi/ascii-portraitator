/** Where the nodes without a place of their own stand: each to the right of what it takes. */
import type { Graph, GraphNode } from '../../engine'
import { portsOf } from './edit'
import type { Canvas, Place } from './types'

export const cardWidth = 240
const gap = { x: 60, y: 24 }

/** The room a card covers on the canvas. */
export interface Box extends Place {
  height: number
}

/** About how high a card is: its title, a row for each port, its picture and its button. */
export const heightOf = (node?: GraphNode) => 230 + (node ? portsOf(node).length * 24 : 24)

/** The nearest place at or below `at` where a card of this height covers no other. */
export function freePlace(at: Place, taken: readonly Box[], height = heightOf()): Place {
  let { y } = at
  for (let other; (other = taken.find((each) => Math.abs(at.x - each.x) < cardWidth && y < each.y + each.height && each.y < y + height)); ) {
    y = other.y + other.height + gap.y
  }
  return { x: at.x, y }
}

/** The room that the placed nodes of a graph cover. */
export const boxesOf = (graph: Graph, places: Readonly<Record<string, Place>>): Box[] =>
  graph.nodes.flatMap((node) => (places[node.id] ? [{ ...places[node.id]!, height: heightOf(node) }] : []))

/** A place for every node; those that have one keep it. */
export function placesOf({ graph, positions }: Pick<Canvas, 'graph' | 'positions'>): Record<string, Place> {
  const places: Record<string, Place> = {}
  for (const { id } of graph.nodes) if (positions[id]) places[id] = positions[id]
  const nodes = new Map(graph.nodes.map((node) => [node.id, node]))
  const place = (id: string, seen: Set<string>): Place => {
    const known = places[id]
    if (known) return known
    seen.add(id)
    const inputs = portsOf(nodes.get(id)!)
      .flatMap(({ from }) => (from && !seen.has(from) && nodes.has(from) ? [place(from, seen)] : []))
    const beside = inputs.length ? { x: Math.max(...inputs.map(({ x }) => x)) + cardWidth + gap.x, y: inputs[0]!.y } : { x: 0, y: 0 }
    return (places[id] = freePlace(beside, boxesOf(graph, places), heightOf(nodes.get(id))))
  }
  for (const { id } of graph.nodes) place(id, new Set())
  return places
}

/** The nodes of a graph from left to right, which is the order the keyboard reaches them in. */
export const leftToRight = (graph: Graph, places: Readonly<Record<string, Place>>) =>
  [...graph.nodes].sort((a, b) => places[a.id]!.x - places[b.id]!.x || places[a.id]!.y - places[b.id]!.y)
