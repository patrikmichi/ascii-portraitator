import type { Params } from '../../engine'

/** One character to a cell, half again as tall as wide. */
export const textGrid = ({ columns }: Params, aspect: number) => ({
  columns: columns as number,
  rows: Math.max(1, Math.round(((columns as number) * aspect * 2) / 3)),
})
