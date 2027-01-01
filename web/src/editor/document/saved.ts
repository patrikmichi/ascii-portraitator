/**
 * How a canvas is saved. One style in a chain is written as a recipe with the places of its cards,
 * as before; every other canvas as its graph, which versions before it refuse.
 */
import { parseGraph, parseRecipe } from '../../effects'
import type { Graph, PostStep } from '../../engine'
import type { Canvas } from '../canvas/types'
import { graphOf } from '../flow/graph'
import { layout } from '../flow/layout'
import { readPositions, renumbered } from '../flow/positions'
import type { Doc } from '../history'
import { inStep, readSteps } from './lens'
import type { Branched, Mark, Marks, Positions } from './branches'
import { marksOf, viewOf } from './state'

export interface Plain {
  /** Under the cards of the Flow screen. */
  positions: Positions
  bypassed: readonly PostStep[] | undefined
}

/** What the recipe of a document leaves to be said, where the recipe says its whole canvas. */
export function plainOf(doc: Doc): Plain | undefined {
  if (!doc.canvas) return { positions: {}, bypassed: doc.bypassed }
  const view = viewOf(doc)
  if (!view || view.branches.list.length > 1 || view.branches.merges) return
  const positions = renumbered(withPlaces(doc.canvas.graph, view), [view.branches.list[0]!.id])
  return { positions, bypassed: doc.bypassed }
}

/**
 * The places of the cards, with one for each that only its place would bring back: the export, and
 * the adjustments where they are the usual ones. It is the place the card is shown at without one.
 */
function withPlaces(graph: Graph, { branches, positions }: Branched): Positions {
  const { recipe, id } = branches.list[0]!
  const usual = parseRecipe({ version: 1, style: recipe.style })
  const plain = same([recipe.adjust, recipe.faceDetail], [usual.adjust, usual.faceDetail])
  const lost = graph.nodes.flatMap((node) => {
    const card = node.type === 'export' ? `${id}:output` : node.type === 'adjust' && plain ? 'adjust' : undefined
    return card === undefined || positions[card] ? [] : [card]
  })
  if (!lost.length) return positions
  const shown = layout(graphOf(branches), [id])
  return { ...positions, ...Object.fromEntries(lost.map((card) => [card, shown[card]!])) }
}

const same = (one: unknown, other: unknown) => JSON.stringify(one) === JSON.stringify(other)

/** What a project holds of a document's nodes. Where each style is from is not part of a project. */
export function savedNodes(doc: Doc): { positions?: Positions; bypassed?: Plain['bypassed']; canvas?: Canvas; marks?: Marks } {
  const plain = plainOf(doc)
  if (plain) return plain
  const off = Object.entries(marksOf(doc)).flatMap(([id, { bypassed }]) => (bypassed?.length ? [[id, { bypassed }] as const] : []))
  return { canvas: doc.canvas!, marks: Object.fromEntries(off) }
}

/** The canvas of a saved document. Throws where it holds none. */
export function readCanvas(saved: unknown): Canvas {
  const { graph, positions, chosen } = (saved ?? {}) as { graph?: unknown; positions?: unknown; chosen?: unknown }
  if (chosen !== undefined && typeof chosen !== 'string') throw new Error('The chosen node is no name.')
  // A graph from outside may hold two lengths in one picture, of which Studio could show the other.
  return { graph: inStep(parseGraph(graph)), positions: readPositions(positions), ...(chosen !== undefined && { chosen }) }
}

/**
 * What is known of the nodes of a saved canvas. `more` reads what one kind of save holds of a
 * node beside the effects switched off.
 */
export function readMarks(saved: unknown = {}, more: (mark: Record<string, unknown>) => Mark = () => ({})): Marks {
  if (typeof saved !== 'object' || saved === null) throw new Error('What is known of the nodes is no list.')
  return Object.fromEntries(
    Object.entries(saved).map(([id, value]) => {
      const mark = (value ?? {}) as Record<string, unknown>
      return [id, { ...more(mark), ...(mark.bypassed !== undefined && { bypassed: readSteps(mark.bypassed) }) }]
    }),
  )
}
