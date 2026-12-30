import type { Bitmap } from './bitmap'
import { sameValue } from './curve'
import type { CellContext, Params, ParamValue, StyleEffect } from './effect'
import type { CellGrid } from './grid'
import type { Store } from './store'

interface Kept {
  key: string
  /** The settings the style's `cells` read, with their values then. */
  read: Map<string, ParamValue | undefined>
  grid: CellGrid
}

const copy = (grid: CellGrid): CellGrid => ({
  ...grid,
  index: grid.index.slice(),
  coverage: grid.coverage.slice(),
  colors: grid.colors.slice(),
})

/**
 * A style's cells, which keeps the last grid of each style and layer for a frame in the store. Many
 * settings are read only by the passes, so a grid holds until a setting that `cells` read, or
 * the characters of the style, change. `key` names everything else the context takes from
 * outside the frame.
 */
export function createCellCache(store: Store) {
  return (style: StyleEffect, context: CellContext, frame: Bitmap, key: readonly unknown[], layer: number | string = 0): CellGrid => {
    // Layers of one style would otherwise take each other's place.
    const slot = `cells ${layer} ${style.id}`
    // `shapes` draws the characters, whichever settings `cells` itself reads.
    const characters = style.characters?.(context.params)
    const name = JSON.stringify([key, characters, context.columns, context.rows, context.seed, context.cycle])
    const last = store.get<Kept>(frame, slot)
    if (last?.key === name && [...last.read].every(([id, value]) => sameValue(context.params[id], value))) return copy(last.grid)
    const read = new Map<string, ParamValue | undefined>()
    const params: Params = new Proxy(context.params, {
      get: (target, id: string) => {
        read.set(id, target[id])
        return target[id]
      },
    })
    const grid = style.cells({ ...context, params })
    const marks = (grid.marks?.strength.byteLength ?? 0) + (grid.marks?.of?.byteLength ?? 0) + (grid.marks?.unseen?.byteLength ?? 0)
    const bytes = grid.index.byteLength + grid.coverage.byteLength + grid.colors.byteLength + marks
    store.set(frame, slot, { key: name, read, grid } satisfies Kept, bytes)
    return copy(grid)
  }
}
