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

/** The room that a new card may come to take, with its picture and a button under it. */
export const roomOf = (node?: GraphNode) => 290 + (node ? portsOf(node).length * 24 : 24)

/** A part of the canvas. */
export interface View extends Place {
  width: number
  height: number
}

/**
 * A place for cards of this size on which they cover no other: `at` where that is one and, unless
 * the spot is `exact`, is in view; else the nearest in view; else below what is in the way.
 */
export function clearPlace(at: Place, taken: readonly Box[], { width = cardWidth, height }: { width?: number; height: number }, view?: View, exact = false): Place {
  const over = ({ x, y }: Place) => taken.find((each) => x < each.x + cardWidth && each.x < x + width && y < each.y + each.height && each.y < y + height)
  const inside = ({ x, y }: Place) => !view || (x >= view.x && y >= view.y && x + width <= view.x + view.width && y + height <= view.y + view.height)
  if (!over(at) && (exact || inside(at))) return at
  if (view) {
    const step = Math.max(20, view.width / 60)
    let best: Place | undefined
    let nearest = Infinity
    for (let x = view.x; x + width <= view.x + view.width; x += step) {
      for (let y = view.y; y + height <= view.y + view.height; y += step) {
        const far = Math.hypot(x - at.x, y - at.y)
        if (far < nearest && !over({ x, y })) [best, nearest] = [{ x, y }, far]
      }
    }
    if (best) return best
  }
  let { y } = at
  for (let other; (other = over({ x: at.x, y })); ) y = other.y + other.height + gap.y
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

/** How far to move a span for it to be in sight: not at all where it is, and from its start where it is too long. */
export const shiftInto = (from: number, to: number, size: number, margin = 16) => Math.max(margin - from, Math.min(0, size - margin - to))
