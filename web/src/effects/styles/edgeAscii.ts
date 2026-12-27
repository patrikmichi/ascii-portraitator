import {
  createCellGrid,
  eachTone,
  noMarks,
  luma,
  setCell,
  shapeMatcher,
  toneRange,
  type Bitmap,
  type Params,
  type StyleEffect,
} from '../../engine'
import { columnsParam, glyphsOf, invertParam, ratioParam, style, zoneStrengths } from './common'

/** Tone under the contours, quieter than the lines. */
const ramp = ' .:;+='
/** By the direction of the line, clockwise from level. */
const lines = ['-', '\\', '|', '/']
/** Samples per cell and axis. */
const fine = 4
/** Characters are taller than wide. */
const cellHeight = 1.5

interface Contour {
  /** Size of the steps across the cell, 0 to about 1. */
  strength: number
  /** Index into `lines`. */
  line: number
  /** Whether the contour runs more up than across. */
  steep: boolean
}

/**
 * The dominant step of brightness in each cell, from the gradients of its samples. Clear
 * pixels count as the background, so that the outline of the subject is a contour too.
 */
function contours(samples: Bitmap, columns: number, rows: number, background: number): Contour[] {
  const { width, height, data } = samples
  const { lower, upper } = toneRange(samples)
  const values = new Float64Array(width * height)
  for (let i = 0; i < values.length; i++) {
    const alpha = data[i * 4 + 3]! / 255
    const light = (luma([data[i * 4]!, data[i * 4 + 1]!, data[i * 4 + 2]!]) - lower) / (upper - lower)
    values[i] = Math.max(0, Math.min(1, light)) * alpha + background * (1 - alpha)
  }
  const at = (x: number, y: number) =>
    values[Math.max(0, Math.min(height - 1, y)) * width + Math.max(0, Math.min(width - 1, x))]!
  return Array.from({ length: columns * rows }, (_, cell) => {
    let xx = 0
    let yy = 0
    let xy = 0
    const left = (cell % columns) * fine
    const top = Math.floor(cell / columns) * fine
    for (let y = top; y < top + fine; y++) {
      for (let x = left; x < left + fine; x++) {
        const across = at(x + 1, y - 1) + 2 * at(x + 1, y) + at(x + 1, y + 1)
        const before = at(x - 1, y - 1) + 2 * at(x - 1, y) + at(x - 1, y + 1)
        const below = at(x - 1, y + 1) + 2 * at(x, y + 1) + at(x + 1, y + 1)
        const above = at(x - 1, y - 1) + 2 * at(x, y - 1) + at(x + 1, y - 1)
        const gx = (across - before) / 4
        // In the same units as across, although samples are taller than wide.
        const gy = (below - above) / 4 / cellHeight
        xx += gx * gx
        yy += gy * gy
        xy += gx * gy
      }
    }
    const spread = Math.hypot(xx - yy, 2 * xy)
    const sum = xx + yy
    const gradient = (Math.atan2(2 * xy, xx - yy) / 2) * (180 / Math.PI)
    // The line runs across the gradient.
    const angle = (gradient + 270) % 180
    return {
      // Two directions that cancel out are texture, not a contour.
      strength: sum > 0 && spread / sum > 0.45 ? Math.sqrt((sum + spread) / 2) / fine : 0,
      line: Math.round(angle / 45) % 4,
      steep: Math.abs(angle - 90) < 45,
    }
  })
}

const characters = ({ fill }: Params): string => (fill ? ramp : ' ') + lines.join('')

export const edgeAscii: StyleEffect = style({
  id: 'edge-ascii',
  label: 'Edge ASCII',
  params: [
    columnsParam(120),
    ratioParam('edges', 'Contours', 0.5, 0, 1),
    { id: 'fill', label: 'Fill with tone', type: 'boolean', default: true, primary: true },
    invertParam,
  ],
  grid: ({ columns }, aspect) => ({
    columns: columns as number,
    rows: Math.max(1, Math.round(((columns as number) * aspect) / cellHeight)),
  }),
  characters,
  cells: (context) => {
    const { columns, rows, painter, params, sample } = context
    const glyphs = glyphsOf({ characters }, params)
    const grid = createCellGrid(columns, rows, glyphs)
    const first = glyphs.length - lines.length
    const edges = contours(sample(columns * fine, rows * fine), columns, rows, painter.lightInk ? 0 : 1)
    const threshold = 0.17 - 0.14 * (params.edges as number)
    // The characters under the contours, matched by shape like those of ASCII.
    const fills = glyphs.slice(0, first).map((_, i) => i)
    const matched = () => {
      const match = shapeMatcher(context.shapes())
      const zoned = zoneStrengths(context)
      return (cell: number, byTone: number) => match(zoned(cell).map((each) => each * 0.9), byTone, fills)
    }
    // Without a fill there is only the space to choose.
    const choose = params.fill ? matched() : () => 0
    const marked = noMarks(columns * rows)
    eachTone(
      sample(columns, rows),
      painter,
      ({ cell, color, alpha, coverage, strength, noise }) => {
        const edge = edges[cell]!
        const step = edge.steep ? 1 : columns
        const column = cell % columns
        const before = edge.steep && column === 0 ? undefined : edges[cell - step]
        const after = edge.steep && column === columns - 1 ? undefined : edges[cell + step]
        // A contour two cells wide keeps the stronger of them, unless they are alike.
        const beside = Math.max(before?.strength ?? 0, after?.strength ?? 0)
        if (edge.strength > threshold && edge.strength * 1.6 >= beside) {
          // In the photo colors the line stands out from its own surroundings.
          const tint = painter.lightInk ? 0.5 : -0.35
          setCell(grid, cell, first + edge.line, alpha, painter.paint(color, coverage, coverage, tint))
          marked[cell] = strength
        } else {
          const last = first - 1
          const byTone = Math.max(0, Math.min(last, Math.floor(strength * 0.9 * last + noise)))
          const index = choose(cell, byTone)
          const paint = painter.paint(color, coverage, (0.35 + 0.45 * strength) * coverage)
          setCell(grid, cell, index, alpha, paint)
          if (glyphs[index] !== ' ') marked[cell] = strength
        }
      },
      params.invert === true,
    )
    grid.marks = { strength: marked }
    return grid
  },
  shader: `
vec4 effect(vec2 position) {
  ivec2 cell = cellAt(position);
  if (cellCoverage(cell) == 0.0) return vec4(0.0);
  return vec4(cellColor(cell, 0), crispGlyph(cellIndex(cell), position / cellSize() - vec2(cell)));
}`,
})
