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
