import type { CellGrid, Marks } from './grid'
import { hash } from './random'
import { nth } from './select'

/**
 * Which cells are among the share `share` of those that are there: the ones with the highest
 * score, NaN standing for a cell that is not there. Of the cells that tie at the edge, a hash of
 * their place picks as many as are still needed, so that they lie scattered.
 */
function highest(scores: Float64Array, width: number, share: number): Uint8Array {
  const chosen = new Uint8Array(scores.length)
  const visible = scores.filter((score) => !Number.isNaN(score))
  const wanted = Math.round(visible.length * share)
  if (!wanted) return chosen
  const edge = nth(visible, visible.length - wanted)
  let needed = wanted
  const tied: number[] = []
  for (let cell = 0; cell < scores.length; cell++) {
    if (scores[cell]! > edge) {
      chosen[cell] = 1
      needed--
    } else if (scores[cell] === edge) tied.push(cell)
  }
  // The hash and then the place itself, in one exact number that no two cells share.
  const places = scores.length
  const keys = Float64Array.from(
    tied,
    (cell) => hash(0, cell % width, Math.floor(cell / width)) * 16777216 * places + cell,
  )
  const least = nth(keys.slice(), keys.length - needed)
  for (const key of keys) if (key >= least) chosen[key % places] = 1
  return chosen
}

/** The covered cells of each mark. */
function cellsOf(of: Int32Array, marks: number, coverage: Uint8Array): Float64Array {
  const cells = new Float64Array(marks)
  for (let cell = 0; cell < of.length; cell++) if (of[cell]! >= 0 && coverage[cell]) cells[of[cell]!]!++
  return cells
}

/**
 * `highest` for marks of several cells: the strongest ones, until what they cover is as near to
 * the share of what all of them cover as whole marks come.
 */
function heaviest(
  { of, strength, weight }: Marks & { of: Int32Array },
  coverage: Uint8Array,
  share: number,
): Uint8Array {
  const size = (weight ?? cellsOf(of, strength.length, coverage)).map((each, mark) =>
    Number.isNaN(strength[mark]!) ? 0 : each,
  )
  const total = size.reduce((sum, each) => sum + each, 0)
  const order = [...size.keys()]
    .filter((mark) => size[mark])
    .sort((a, b) => strength[b]! - strength[a]! || hash(0, a, 0) - hash(0, b, 0) || a - b)
  const chosen = new Uint8Array(strength.length)
  let covered = 0
  for (const mark of order) {
    if (covered + size[mark]! / 2 >= total * share) break
    chosen[mark] = 1
    covered += size[mark]!
  }
  return chosen
}

/**
 * Takes out of a style's cells the marks that the share `share` of coverage leaves out, the
 * faintest first. Changes nothing else, so what stays is drawn as with everything marked.
 */
export function leaveOut(grid: CellGrid, share: number): CellGrid {
  const { marks, columns, rows, coverage } = grid
  if (share >= 1 || !marks) return grid
  const { of, strength } = marks
  const chosen = of ? heaviest({ ...marks, of }, coverage, share) : highest(strength, columns, share)
  const faint = marks.unseen && highest(marks.unseen, columns, share)
  const kept = new Uint8Array(columns * rows)
  const whole = coverage.slice()
  for (let cell = 0; cell < columns * rows; cell++) {
    const mark = of ? of[cell]! : cell
    const there = mark >= 0 && !Number.isNaN(strength[mark]!)
    if (there) kept[cell] = chosen[mark] ? 2 : 1
    else if (marks.unseen && !Number.isNaN(marks.unseen[cell]!)) kept[cell] = faint![cell] ? 2 : 1
    if (kept[cell] !== 2) coverage[cell] = 0
  }
  grid.kept = kept
  grid.whole = whole
  return grid
}
