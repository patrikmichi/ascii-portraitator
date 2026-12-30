/** What a connection joins and what deleting a node takes away. */
import type { Recipe } from '../../engine'
import { added as withLayer, nextLayer, removed as withoutLayer, stackOf } from '../layers/stack'
import { addedText, removedText, textsOf } from '../text/texts'
import { changed, select, selectedBranch, type Branches } from './branches'
import { offers, type FlowNode, type Graph } from './graph'

const branch = (branches: Branches, id: number) => branches.list.find((each) => each.id === id)!

const nodeOf = ({ nodes }: Graph, id: string) => nodes.find((node) => node.id === id)

/** A style or a text of one branch, which another takes as a layer of its own. */
export interface Join {
  from: FlowNode & { type: 'style' | 'text' }
  to: number
}

/** What a connection would join, or nothing where the engine could not draw it. */
export function joining(graph: Graph, branches: Branches, source: string, target: string): Join | undefined {
  const from = nodeOf(graph, source)
  const into = nodeOf(graph, target)
  if (from?.type !== 'style' && from?.type !== 'text') return
  if (into?.type !== 'combine' && into?.type !== 'effect' && into?.type !== 'output') return
  if (into.branch === from.branch || !offers(branch(branches, into.branch).recipe)[from.type]) return
  return { from, to: into.branch }
}

export function joined(branches: Branches, { from, to }: Join, masked: boolean): Branches {
  const chosen = select(branches, to)
  const own = selectedBranch(chosen)
  const recipe =
    from.type === 'text' ? addedText(own.recipe, from.text) : withLayer(own.recipe, nextLayer(own.recipe, { ...own.recipe, ...from.layer }, masked))
  return changed(chosen, { ...own, recipe })
}

export type Removal =
  | { branch: number; kind: 'branch' }
  | { branch: number; kind: 'effect'; effect: string }
  | { branch: number; kind: 'change'; update(recipe: Recipe): Recipe }

/**
 * What deleting a node does. The photo, its adjustments and the last branch stay, and a combine
 * node goes by itself with the last of what it brings together.
 */
export function removal(graph: Graph, branches: Branches, id: string): Removal | undefined {
  const node = nodeOf(graph, id)
  if (!node || !('branch' in node)) return
  const whole = branches.list.length > 1 ? ({ branch: node.branch, kind: 'branch' } as const) : undefined
  switch (node.type) {
    case 'style':
      // One of several layers leaves the branch its others; the only one takes the branch along.
      return stackOf(branch(branches, node.branch).recipe).length > 1
        ? { branch: node.branch, kind: 'change', update: (recipe) => withoutLayer(recipe, node.index) }
        : whole
    case 'text':
      return { branch: node.branch, kind: 'change', update: (recipe) => (textsOf(recipe)[node.index] ? removedText(recipe, node.index) : recipe) }
    case 'effect':
      return { branch: node.branch, kind: 'effect', effect: node.step.id }
    case 'output':
      return whole
    case 'combine':
      return
  }
}
