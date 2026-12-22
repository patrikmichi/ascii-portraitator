import type { CellGrid, Params } from '../engine'

/** The styles whose cells are characters, which text and SVG can therefore hold. */
export const textStyles = [
  'ascii',
  'edge-ascii',
  'half-block',
  'full-block',
  'braille',
  'word-fill',
  'falling-code',
  'typewriter',
] as const

export type TextStyle = (typeof textStyles)[number]

/** Whether a look can be text: letters typed over one another cannot. */
export const isTextStyle = (style: string, params?: Params): style is TextStyle =>
  (textStyles as readonly string[]).includes(style) && !(style === 'typewriter' && Number(params?.strikes) > 1)

const shades = ' ░▒▓█'
/** Thresholds for marks that are only on or off, so that middle tones become a pattern. */
const bayer = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5]
/** Bit of each dot in a braille character, by row, then column. */
const dots = [
  [0x01, 0x08],
  [0x02, 0x10],
  [0x04, 0x20],
  [0x40, 0x80],
]

/**
 * One line per row of characters. A character is one cell, except that half blocks hold two
 * cells on top of each other and braille two by four. Empty cells are blank, so every line has
 * the full width.
 */
export function toText(cells: CellGrid, style: TextStyle): string {
  const { columns, rows, glyphs, index, coverage, planes } = cells
  if (style === 'typewriter' && planes > 1) throw new Error('Letters typed over one another have no text form.')
  const covered = (column: number, row: number) => row < rows && column < columns && coverage[row * columns + column]! > 0
  const value = (column: number, row: number) => (covered(column, row) ? index[row * columns + column]! : 0)
  const half = (column: number, row: number) =>
    covered(column, row) && value(column, row) / 255 > (bayer[(row % 4) * 4 + (column % 4)]! + 0.5) / 16

  const [wide, high] = style === 'braille' ? [2, 4] : style === 'half-block' ? [1, 2] : [1, 1]
  const character = (column: number, row: number): string => {
    if (style === 'braille') {
      let bits = 0
      dots.forEach((pair, dy) =>
        pair.forEach((bit, dx) => {
          if (value(column + dx, row + dy)) bits |= bit
        }),
      )
      return String.fromCodePoint(0x2800 + bits)
    }
    if (style === 'half-block') {
      const [top, bottom] = [half(column, row), half(column, row + 1)]
      return top ? (bottom ? '█' : '▀') : bottom ? '▄' : ' '
    }
    if (style === 'full-block') return shades[Math.round((value(column, row) / 255) * (shades.length - 1))]!
    return covered(column, row) ? glyphs[value(column, row)]! : ' '
  }

  let text = ''
  for (let row = 0; row < rows; row += high) {
    for (let column = 0; column < columns; column += wide) text += character(column, row)
    text += '\n'
  }
  return text
}
