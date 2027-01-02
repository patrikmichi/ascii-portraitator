import { isMerged, layersOf, looksIn, type AnyRecipe, type CellGrid, type LayerStatus, type MergeMask, type Params, type Photo, type Recipe, type Renderer } from '../engine'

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
  (textStyles as readonly string[]).includes(style) && !(style === 'typewriter' && params?.strikes !== 1)

/** What a message calls a layer: its name, else its place from the bottom and its style. */
export const layerName = ({ index, layer }: LayerStatus): string =>
  layer.name ? `"${layer.name}"` : `${index + 1} (${layer.style.id})`

/**
 * The layer a text export holds: the chosen one, and without a choice the topmost of those
 * drawn whose style is text.
 */
export function textLayer(layers: readonly LayerStatus[], chosen?: number): LayerStatus {
  const holds = ({ omitted, layer }: LayerStatus) => !omitted && isTextStyle(layer.style.id, layer.style.params)
  if (chosen !== undefined) {
    const found = layers[chosen]
    if (!found) throw new Error(`The recipe has no layer ${chosen}.`)
    if (found.omitted) throw new Error(`Layer ${layerName(found)} is not drawn: ${found.omitted}.`)
    if (!holds(found)) throw new Error(`Layer ${layerName(found)} has no text form.`)
    return found
  }
  const found = layers.findLast(holds)
  if (found) return found
  const [only] = layers
  throw new Error(layers.length === 1 ? `This ${only!.layer.style.id} look has no text form.` : 'No drawn layer has a text form.')
}

export const textNotice = 'Texts laid over the picture are not part of text output.'

export const graphVectorNotice = 'It holds one style drawn from the photo; the rest of the graph is not part of it.'

export const mergedTextNotice = 'Text holds one layer of one side; the merges, their masks and effects are not part of it.'

/** What a mask made of the cutout does without one; nothing for the other masks. */
export function uncutNotice({ source, invert }: MergeMask, mask = `the ${source} mask`): string | undefined {
  if (source !== 'person' && source !== 'background') return
  const all = (source === 'person') !== invert
  return `The photo is not cut out, so ${mask} covers ${all ? 'everything: the top input shows everywhere' : 'nothing: the top input does not show'}.`
}

/** The same for every merge of a picture, each told once. */
export const uncutNotices = (picture: AnyRecipe): string[] =>
  isMerged(picture)
    ? [...new Set(picture.nodes.flatMap((node) => (node.type === 'merge' && node.mask && uncutNotice(node.mask)) || []))]
    : []

/** The topmost side of a picture that can be text, and its only one where it has no merge. */
export function textSide(picture: AnyRecipe, photo: Parameters<typeof layersOf>[1]): Recipe | undefined {
  return looksIn(picture).findLast((look) => layersOf(look, photo).some(({ omitted, layer }) => !omitted && isTextStyle(layer.style.id, layer.style.params)))
}

/** With a `phase`, of a moving picture as it stands there. */
export async function renderText(renderer: Renderer, photo: Photo, picture: AnyRecipe, layer?: number, phase?: number): Promise<string> {
  const sides = looksIn(picture)
  if (sides.length > 1 && !textSide(picture, photo)) throw new Error('No side of this merged picture has a text form.')
  const recipe = sides.length > 1 ? textSide(picture, photo)! : sides[0]!
  const { index, layer: found } = textLayer(layersOf(renderer.parse(recipe), photo), layer)
  return toText(await renderer.cells(photo, recipe, index, { phase }), found.style.id as TextStyle)
}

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
