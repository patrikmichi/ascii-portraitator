/** Whether a style can show the letters of a text that is part of the photo. */
import { layersOf, textBox, type Recipe, type Text } from '../../engine'
import type { Font } from 'opentype.js'

/**
 * How many of a style's columns the em of a text has to span to be read, from looking at every
 * style with a text of 6 to 30 columns an em. Smooth and inked styles follow the letters' edges,
 * cells and dots need more, and characters that stand for tones need the most.
 */
const needed: readonly [columns: number, styles: readonly string[]][] = [
  [9, ['braille', 'half-block', 'full-block', 'low-poly', 'triangles', 'cmyk-halftone', 'risograph', 'woodcut', 'comic', 'pencil-sketch', 'contour-map', 'hex-mosaic', 'scanlines', 'spiral', 'flow-lines', 'wave-lines', 'oil-paint']],
  [16, ['engraved', 'stipple', 'paper-cut']],
  [22, ['ascii', 'concentric-rings']],
  [30, ['edge-ascii', 'typewriter', 'word-fill', 'falling-code']],
]
const usual = 12

/** The smallest size at which the layer that draws the text shows its letters. `shape` is the picture's width over its height. */
function readableSize(recipe: Recipe, shape: number, masked: boolean): number {
  // The topmost layer that draws the subject, which a text in the photo is part of.
  const drawing = layersOf(recipe, { mask: masked ? true : undefined }).findLast(
    ({ omitted, layer }) => !omitted && !(masked && layer.area === 'background'),
  )
  if (!drawing) return 0
  const { id, params } = drawing.layer.style
  const columns = needed.find(([, styles]) => styles.includes(id))?.[0] ?? usual
  return (columns * Math.max(1, shape)) / (params.columns as number)
}

export const reads = (recipe: Recipe, text: Text, shape: number, masked: boolean): boolean =>
  text.size >= readableSize(recipe, shape, masked) - 0.001

/**
 * The size a text takes as it becomes part of the photo: large enough to be read, as far as it
 * stays within the picture where it is and as it is turned, and never smaller than it was.
 */
export function raisedSize(recipe: Recipe, text: Text, shape: number, masked: boolean, font: Font): number {
  const picture = { width: 1000 * shape, height: 1000 }
  const { x, y, corners } = textBox(text, picture, font)
  /** How often its present size fits between its centre and the edges. */
  const room = Math.min(
    ...corners.flatMap(([cornerX, cornerY]) =>
      [
        [cornerX - x, x, picture.width],
        [cornerY - y, y, picture.height],
      ].map(([reach, at, length]) => (reach ? (reach! > 0 ? length! - at! : at!) / Math.abs(reach!) : Infinity)),
    ),
  )
  const wanted = Math.ceil(readableSize(recipe, shape, masked) * 1000) / 1000
  const fitting = Math.floor(text.size * room * 1000) / 1000
  return Math.max(text.size, Math.min(1, wanted, fitting))
}
