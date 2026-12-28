import type { Rgb } from './color'

/** What a style draws, cell by cell from the top left. Drawing, text and SVG all read it. */
export interface CellGrid {
  columns: number
  rows: number
  /** Characters the indices stand for, or empty when the indices are tones. */
  glyphs: readonly string[]
  /** Glyph or tone per cell. */
  index: Uint16Array
  /** How much of the cell the subject covers, 0 to 255. An empty cell is 0 and is not drawn. */
  coverage: Uint8Array
  /**
   * RGB per cell, `planes` grids one after another. The first plane is the mark's color, the
   * one text and SVG use; a style's passes may read more.
   */
  colors: Uint8Array
  planes: number
  /** The marks that coverage chooses among. Without them nothing is left out. */
  marks?: Marks
  /** The coverage of every cell, those left out too, which passes shape their marks by. */
  whole?: Uint8Array
  /** What coverage did to each cell, when it leaves some out: 0 is in no mark, 1 left out, 2 kept. */
  kept?: Uint8Array
}

export interface Marks {
  /** The mark each cell is part of, -1 for none. Without this every cell is a mark of its own. */
  of?: Int32Array
  /** The strength each mark is drawn with, NaN for one that is not there. */
  strength: Float64Array
  /** How much of the picture each mark of several cells covers, the number of its cells by default. */
  weight?: Float64Array
  /**
   * The strength of the mark of each cell that does not show on the sheet, NaN elsewhere. Other
   * backdrops show these, so coverage takes the same share of them, apart from the rest.
   */
  unseen?: Float64Array
}

/** A strength for each of `count` marks, none of them there yet. */
export const noMarks = (count: number): Float64Array => new Float64Array(count).fill(NaN)

export function createCellGrid(columns: number, rows: number, glyphs: readonly string[] = [], planes = 1): CellGrid {
  const cells = columns * rows
  return {
    columns,
    rows,
    glyphs,
    index: new Uint16Array(cells),
    coverage: new Uint8Array(cells),
    colors: new Uint8Array(cells * planes * 3),
    planes,
  }
}

export function setCell(grid: CellGrid, cell: number, index: number, coverage: number, ...colors: Rgb[]): void {
  grid.index[cell] = index
  grid.coverage[cell] = coverage
  for (let plane = 0; plane < colors.length; plane++) {
    const color = colors[plane]!
    const at = (plane * grid.columns * grid.rows + cell) * 3
    grid.colors[at] = color[0]
    grid.colors[at + 1] = color[1]
    grid.colors[at + 2] = color[2]
  }
}

/**
 * Gives every cell without a mark the one of its most covered neighbor, so that marks reach a
 * cell past where the style put them. Where a layer is cut along the mask afterwards, this
 * leaves none of the edge bare.
 */
export function spread(grid: CellGrid): CellGrid {
  const { columns, rows, planes, coverage, whole, kept } = grid
  const count = columns * rows
  const own = whole ?? coverage
  const out = {
    ...grid,
    index: grid.index.slice(),
    coverage: coverage.slice(),
    colors: grid.colors.slice(),
    ...(whole && { whole: whole.slice() }),
    ...(kept && { kept: kept.slice() }),
  }
  for (let cell = 0; cell < count; cell++) {
    if (own[cell]) continue
    const column = cell % columns
    const row = (cell - column) / columns
    let from = -1
    for (let y = Math.max(0, row - 1); y <= Math.min(rows - 1, row + 1); y++) {
      for (let x = Math.max(0, column - 1); x <= Math.min(columns - 1, column + 1); x++) {
        const near = y * columns + x
        if (own[near] && (from < 0 || own[near]! > own[from]!)) from = near
      }
    }
    if (from < 0) continue
    out.index[cell] = grid.index[from]!
    out.coverage[cell] = coverage[from]!
    if (whole) out.whole![cell] = whole[from]!
    if (kept) out.kept![cell] = kept[from]!
    for (let plane = 0; plane < planes; plane++) {
      out.colors.set(grid.colors.subarray((plane * count + from) * 3, (plane * count + from) * 3 + 3), (plane * count + cell) * 3)
    }
  }
  return out
}
