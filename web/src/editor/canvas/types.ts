/** A graph as the editor holds it: what is drawn, and where its nodes stand. */
import type { Graph } from '../../engine'

export interface Place {
  x: number
  y: number
}

export interface Canvas {
  graph: Graph
  /** Where each node stands. One without a place is laid out beside its inputs. */
  positions: Readonly<Record<string, Place>>
  /** The style node that Studio edits. */
  chosen?: string
}
