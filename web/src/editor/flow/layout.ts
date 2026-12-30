import type { Graph } from './graph'
import type { Positions } from './positions'

export const nodeWidth = 288
const columnPitch = nodeWidth + 56
/** Above the tallest a node gets. */
const rowPitch = 480

/**
 * A place for every node: its column from left to right, each branch in rows of its own, from
 * the top down, with as many as it has nodes above one another.
 */
export function layout({ nodes }: Graph, branches: readonly number[]): Positions {
  const rows = new Map<number, number>()
  const stacked = new Map<string, number>()
  const places = nodes.map((node) => {
    const branch = 'branch' in node ? node.branch : branches[0]!
    const at = `${branch}:${node.column}`
    const row = stacked.get(at) ?? 0
    stacked.set(at, row + 1)
    rows.set(branch, Math.max(rows.get(branch) ?? 1, row + 1))
    return { node, branch, row }
  })
  const top = new Map<number, number>()
  branches.reduce((above, branch) => {
    top.set(branch, above)
    return above + (rows.get(branch) ?? 1)
  }, 0)
  return Object.fromEntries(places.map(({ node, branch, row }) => [node.id, { x: node.column * columnPitch, y: (top.get(branch)! + row) * rowPitch }]))
}
