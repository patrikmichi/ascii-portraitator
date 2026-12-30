import { stackOf } from '../layers/stack'
import { textsOf } from '../text/texts'
import type { Branches } from './branches'

/** Where nodes were put by hand, by their ids. A node without a place is laid out. */
export type Positions = Readonly<Record<string, { x: number; y: number }>>

/** The positions of a saved project. Throws where they are none. */
export function readPositions(saved: unknown): Positions {
  if (typeof saved !== 'object' || saved === null || Array.isArray(saved)) throw new Error('The node positions are no list of places.')
  return Object.fromEntries(
    Object.entries(saved).map(([id, place]) => {
      const { x, y } = (place ?? {}) as { x?: unknown; y?: unknown }
      if (!Number.isFinite(x) || !Number.isFinite(y)) throw new Error('A node position is not a place.')
      return [id, { x: x as number, y: y as number }]
    }),
  )
}

/** The positions under the ids that a project's branches have when it is opened: 1 from the top down. */
export function renumbered(positions: Positions, branches: readonly number[]): Positions {
  return Object.fromEntries(
    Object.entries(positions).flatMap(([id, place]) => {
      const [, branch, rest] = /^(\d+):(.*)$/.exec(id) ?? []
      if (!branch) return [[id, place]]
      const at = branches.indexOf(Number(branch))
      return at < 0 ? [] : [[`${at + 1}:${rest}`, place]]
    }),
  )
}

/** Where the places of one kind of node in a branch go when its items change their numbers. */
function moved(before: readonly unknown[], after: readonly unknown[]): (number | undefined)[] | undefined {
  const [was, now] = [before, after].map((items) => items.map((item) => JSON.stringify(item)))
  // As many as before and in the same places, or one of them edited where it is.
  if (was!.length === now!.length && now!.filter((item, i) => item !== was![i]).length < 2) return
  const free = [...was!]
  return now!.map((item) => {
    const at = free.indexOf(item)
    if (at < 0) return
    free[at] = ''
    return at
  })
}

/**
 * The positions after a change to the branches. Styles and texts are known by their number, so a
 * place follows its node when one before it is deleted or they change their order.
 */
export function carried(positions: Positions, before: Branches, after: Branches): Positions {
  let next = positions
  for (const { id, recipe } of after.list) {
    const old = before.list.find((branch) => branch.id === id)?.recipe
    if (!old || old === recipe) continue
    for (const [kind, items] of [['style', stackOf], ['text', textsOf]] as const) {
      const from = moved(items(old), items(recipe))
      if (!from) continue
      const key = (index: number) => `${id}:${kind}:${index}`
      const rest = Object.entries(next).filter(([each]) => !each.startsWith(`${id}:${kind}:`))
      const kept = from.flatMap((was, index) => (was !== undefined && next[key(was)] ? [[key(index), next[key(was)]!] as const] : []))
      const result = Object.fromEntries([...rest, ...kept])
      if (JSON.stringify(result) !== JSON.stringify(next)) next = result
    }
  }
  return next
}
