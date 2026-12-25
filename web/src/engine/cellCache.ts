import type { Bitmap } from './bitmap'
import type { CellContext, Params, ParamValue, StyleEffect } from './effect'
import type { CellGrid } from './grid'

interface Kept {
  key: string
  /** The settings the style's `cells` read, with their values then. */
  read: Map<string, ParamValue | undefined>
  grid: CellGrid
}

/** Grids kept per frame, the latest used last, since fine ones take megabytes. */
const keptStyles = 8

const copy = (grid: CellGrid): CellGrid => ({
  ...grid,
  index: grid.index.slice(),
  coverage: grid.coverage.slice(),
  colors: grid.colors.slice(),
})

/**
 * A style's cells, which keeps the last grid of each style for a frame. Many settings are read
 * only by the passes, so a grid holds until a setting that `cells` read changes. `key` names
 * everything else the context takes from outside the frame.
 */
export function createCellCache() {
  const frames = new WeakMap<Bitmap, Map<string, Kept>>()
  return (style: StyleEffect, context: CellContext, frame: Bitmap, key: readonly unknown[]): CellGrid => {
    let styles = frames.get(frame)
    if (!styles) frames.set(frame, (styles = new Map()))
    const name = JSON.stringify([key, context.columns, context.rows, context.seed])
    const last = styles.get(style.id)
    styles.delete(style.id)
    if (last?.key === name && [...last.read].every(([id, value]) => context.params[id] === value)) {
      styles.set(style.id, last)
      return copy(last.grid)
    }
    const read = new Map<string, ParamValue | undefined>()
    const params: Params = new Proxy(context.params, {
      get: (target, id: string) => {
        read.set(id, target[id])
        return target[id]
      },
    })
    const grid = style.cells({ ...context, params })
    if (styles.size >= keptStyles) styles.delete(styles.keys().next().value!)
    styles.set(style.id, { key: name, read, grid })
    return copy(grid)
  }
}
