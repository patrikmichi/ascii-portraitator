import { createCellGrid, eachTone, noMarks, hash, setCell, type CellGrid, type StyleEffect, type Tone } from '../../engine'
import { blueNoise, noiseSize } from './blueNoise'
import { columnsParam, invertParam, squareGrid, isBlank, style } from './common'

type Algorithm = 'ordered' | 'blue-noise' | 'floyd-steinberg' | 'atkinson'

/** Where the error of a cell goes, as cells ahead, rows down and share. */
const kernels = {
  'floyd-steinberg': [
    [1, 0, 7 / 16],
    [-1, 1, 3 / 16],
    [0, 1, 5 / 16],
    [1, 1, 1 / 16],
  ],
  // Keeps a quarter of the error to itself, which gives the higher contrast of early Macs.
  atkinson: [
    [1, 0, 1 / 8],
    [2, 0, 1 / 8],
    [-1, 1, 1 / 8],
    [0, 1, 1 / 8],
    [1, 1, 1 / 8],
    [0, 2, 1 / 8],
  ],
} as const

/** Rounds each value to a level and hands the rest to its neighbors, row by row, back and forth. */
function diffuse(
  values: Float64Array,
  covered: Uint8Array,
  columns: number,
  rows: number,
  steps: number,
  kernel: readonly (readonly [number, number, number])[],
): Uint8Array {
  const levels = new Uint8Array(values.length)
  for (let row = 0; row < rows; row++) {
    const forward = row % 2 === 0 ? 1 : -1
    for (let n = 0; n < columns; n++) {
      const column = forward > 0 ? n : columns - 1 - n
      const cell = row * columns + column
      if (!covered[cell]) continue
      const value = values[cell]! * steps
      const chosen = Math.max(0, Math.min(steps, Math.round(value)))
      levels[cell] = chosen
      const error = (value - chosen) / steps
      for (const [ahead, down, share] of kernel) {
        const x = column + ahead * forward
        const y = row + down
        if (x >= 0 && x < columns && y < rows && covered[y * columns + x]) {
          values[y * columns + x] = values[y * columns + x]! + error * share
        }
      }
    }
  }
  return levels
}

export const dither: StyleEffect = style({
  id: 'dither',
  label: 'Retro dither',
  solid: true,
  params: [
    columnsParam(160),
    {
      id: 'algorithm',
      label: 'Algorithm',
      type: 'choice',
      default: 'ordered',
      options: [
        { value: 'ordered', label: 'Ordered' },
        { value: 'blue-noise', label: 'Blue noise' },
        { value: 'floyd-steinberg', label: 'Floyd–Steinberg' },
        { value: 'atkinson', label: 'Atkinson' },
      ],
      primary: true,
    },
    { id: 'tones', label: 'Tones', type: 'number', default: 4, min: 2, max: 8, step: 1, integer: true, primary: true },
    invertParam,
  ],
  grid: ({ columns }, aspect) => squareGrid(columns as number, aspect),
  cells: ({ params, columns, rows, seed, painter, sample }): CellGrid => {
    const algorithm = params.algorithm as Algorithm
    const steps = (params.tones as number) - 1
    const grid = createCellGrid(columns, rows)
    const tones: Tone[] = []
    const marked = noMarks(columns * rows)
    const unseen = noMarks(columns * rows)
    eachTone(sample(columns, rows), painter, (tone) => tones.push(tone), params.invert === true)

    let diffused: Uint8Array | undefined
    if (algorithm === 'floyd-steinberg' || algorithm === 'atkinson') {
      const values = new Float64Array(columns * rows)
      const covered = new Uint8Array(columns * rows)
      for (const { cell, strength } of tones) {
        values[cell] = strength
        covered[cell] = 1
      }
      diffused = diffuse(values, covered, columns, rows, steps, kernels[algorithm])
    }
    const noise = algorithm === 'blue-noise' ? blueNoise() : undefined
    const shift = [Math.floor(hash(seed, 1, 0) * noiseSize), Math.floor(hash(seed, 2, 0) * noiseSize)] as const

    for (const tone of tones) {
      const { cell, column, row, color, alpha, coverage, strength } = tone
      const threshold = noise
        ? noise[((row + shift[1]) % noiseSize) * noiseSize + ((column + shift[0]) % noiseSize)]!
        : tone.noise
      const chosen = diffused ? diffused[cell]! : Math.min(steps, Math.floor(strength * steps + threshold))
      const value = chosen / steps
      // The photo color modes keep each cell's color, so the pattern shows as tints of it.
      setCell(grid, cell, chosen, alpha, painter.paint(color, coverage, value, 0.65 * (value - strength)))
      const blank = isBlank(painter, grid.colors.subarray(cell * 3, cell * 3 + 3) as unknown as Parameters<typeof isBlank>[1])
      const among = blank ? unseen : marked
      among[cell] = strength
    }
    grid.marks = { strength: marked, unseen }
    return grid
  },
  shader: `
vec4 effect(vec2 position) {
  ivec2 cell = cellAt(position);
  return !drawn(cell) ? vec4(0.0) : vec4(cellColor(cell, 0), 1.0);
}`,
})
