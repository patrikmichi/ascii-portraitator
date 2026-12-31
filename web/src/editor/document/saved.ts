/**
 * How a canvas is saved. One style in a chain is written as a recipe with the places of its cards,
 * as before; every other canvas as its graph, which versions before it refuse.
 */
import { parseGraph, parseRecipe } from '../../effects'
import type { PostStep } from '../../engine'
import type { Canvas } from '../canvas/types'
import { readPositions, renumbered } from '../flow/positions'
import type { Doc } from '../history'
import { readSteps } from './lens'
import type { Mark, Marks, Positions } from './branches'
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
  const positions = renumbered(view.positions, [view.branches.list[0]!.id])
  const usual = parseRecipe({ version: 1, style: doc.recipe.style })
  // A node that changes nothing is built again only for the place of its card.
  const lost = doc.canvas.graph.nodes.some(
    (node) =>
      (node.type === 'export' && !positions['1:output']) ||
      (node.type === 'adjust' &&
        !positions.adjust &&
        JSON.stringify([node.adjust, node.faceDetail]) === JSON.stringify([usual.adjust, usual.faceDetail])),
  )
  return lost ? undefined : { positions, bypassed: doc.bypassed }
}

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
  return { graph: parseGraph(graph), positions: readPositions(positions), ...(chosen !== undefined && { chosen }) }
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
