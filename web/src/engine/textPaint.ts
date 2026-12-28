/** The texts of a picture as pixels, rasterized from their outlines a tile at a time. */
import type { Font } from 'opentype.js'
import type { Bitmap } from './bitmap'
import { RecipeError, type Blend, type Text } from './recipe'
import { textFontById, loadTextFont } from './textFont'
import { layoutText, missingLetters, textName, type PictureSize } from './textLayout'
import type { Tile } from './tiles'

export interface Lettering {
  text: Text
  font: Font
}

/** A text set for one size of the picture. */
export interface SetText {
  text: Text
  x: number
  y: number
  path: Path2D
  outline: number
  /** What the letters and their outline lie within. */
  bounds: Tile
}

/** Whether a text shows: it has something written and is neither hidden nor at opacity 0. */
export const leavesMark = ({ hidden, opacity, content }: Text): boolean => !hidden && opacity > 0 && content.trim() !== ''

/**
 * The texts that leave a mark, with their fonts, which must hold every letter: a missing one is
 * refused by name before anything is drawn.
 */
export function loadLettering(texts: readonly Text[] = []): Promise<Lettering[]> {
  return Promise.all(
    texts.filter(leavesMark).map(async (text) => {
      const font = await loadTextFont(text.font, text.weight)
      const missing = missingLetters(text.content, font)
      if (missing.length) {
        const letters = missing.map((letter) => JSON.stringify(letter)).join(', ')
        const problem = `the ${textFontById(text.font).label} font cannot draw ${letters}`
        throw new RecipeError(`text ${textName(text.content)}`, problem)
      }
      return { text, font }
    }),
  )
}

/** Whether a text is laid over the finished picture, past every effect. */
export const laidLast = ({ into, effects }: Text): boolean => !into && !effects

export function setText({ text, font }: Lettering, picture: PictureSize): SetText {
  const { box, path, outline } = layoutText(text, picture, font)
  // Letters reach past their lines by less than an em in these fonts.
  const reach = text.size * Math.min(picture.width, picture.height) + outline
  const across = box.corners.map(([x]) => x)
  const down = box.corners.map(([, y]) => y)
  const x = Math.floor(Math.min(...across) - reach)
  const y = Math.floor(Math.min(...down) - reach)
  const bounds = { x, y, width: Math.ceil(Math.max(...across) + reach) - x, height: Math.ceil(Math.max(...down) + reach) - y }
  return { text, x: box.x, y: box.y, path: new Path2D(path), outline, bounds }
}

export const touches = ({ bounds }: SetText, area: Tile): boolean =>
  bounds.x < area.x + area.width &&
  bounds.x + bounds.width > area.x &&
  bounds.y < area.y + area.height &&
  bounds.y + bounds.height > area.y

/**
 * Edge of the squares of the picture that letters are rasterized in. A path is not rasterized
 * quite alike on canvases that cut it differently, so they are the same whatever the tiles.
 */
const square = 512
let squares: OffscreenCanvas | undefined

/** The letters on a canvas whose corner is at `left`, `top` of the picture. */
function rasterize(context: OffscreenCanvasRenderingContext2D, set: SetText, left: number, top: number): void {
  const { text, path, outline } = set
  context.save()
  context.translate(set.x - left, set.y - top)
  context.rotate((text.rotation * Math.PI) / 180)
  if (text.outline) {
    context.strokeStyle = text.outline.color
    context.lineWidth = 2 * outline
    context.lineJoin = 'round'
    context.stroke(path)
  }
  context.fillStyle = text.color
  context.fill(path)
  context.restore()
}

/**
 * Draws the part of a text that lies in `area` onto a canvas of that size. The outline goes
 * under the letters, so that it widens them and takes nothing from thin strokes.
 */
export function paintText(context: OffscreenCanvasRenderingContext2D, set: SetText, area: Tile): void {
  squares ??= new OffscreenCanvas(square, square)
  // Rasterized on the processor, so that a picture does not depend on the graphics card.
  const drawn = squares.getContext('2d', { willReadFrequently: true })!
  const from = (at: number) => Math.floor(at / square) * square
  for (let top = from(area.y); top < area.y + area.height; top += square) {
    for (let left = from(area.x); left < area.x + area.width; left += square) {
      if (!touches(set, { x: left, y: top, width: square, height: square })) continue
      drawn.clearRect(0, 0, square, square)
      rasterize(drawn, set, left, top)
      context.drawImage(squares, left - area.x, top - area.y)
    }
  }
}

/** The part of a box that lies in an area it touches. */
export function overlap(box: Tile, area: Tile): Tile {
  const x = Math.max(box.x, area.x)
  const y = Math.max(box.y, area.y)
  const width = Math.min(box.x + box.width, area.x + area.width) - x
  const height = Math.min(box.y + box.height, area.y + area.height) - y
  return { x, y, width, height }
}

/** One channel of each blend mode, from 0 to 1, as the CSS compositing specification has it. */
const blended: Record<Blend, (under: number, over: number) => number> = {
  normal: (_, over) => over,
  multiply: (under, over) => under * over,
  screen: (under, over) => under + over - under * over,
  overlay: (under, over) => (under <= 0.5 ? 2 * under * over : 1 - 2 * (1 - under) * (1 - over)),
  'soft-light': (under, over) => {
    if (over <= 0.5) return under - (1 - 2 * over) * under * (1 - under)
    const lifted = under <= 0.25 ? ((16 * under - 12) * under + 4) * under : Math.sqrt(under)
    return under + (2 * over - 1) * (lifted - under)
  },
  'color-dodge': (under, over) => (under === 0 ? 0 : over >= 1 ? 1 : Math.min(1, under / (1 - over))),
  difference: (under, over) => Math.abs(under - over),
}

export interface Lettered {
  /** The photo's frame with the texts on it. */
  frame: Bitmap
  /** How much of each pixel of the frame the texts cover, which counts as subject. */
  coverage: Uint8Array
}

/**
 * Paints texts that are part of the photo onto a frame of its crop, straight alpha. Pixels that
 * no letter reaches stay exactly as they were.
 */
export function letterInto(frame: Bitmap, texts: readonly Lettering[]): Lettered {
  const data = new Uint8ClampedArray(frame.data)
  const coverage = new Uint8Array(frame.width * frame.height)
  const whole = { x: 0, y: 0, width: frame.width, height: frame.height }
  for (const each of texts) {
    const set = setText(each, frame)
    if (!touches(set, whole)) continue
    const part = overlap(set.bounds, whole)
    const context = new OffscreenCanvas(part.width, part.height).getContext('2d', { willReadFrequently: true })!
    paintText(context, set, part)
    const letters = context.getImageData(0, 0, part.width, part.height).data
    const { opacity, blend } = each.text
    const mix = blended[blend]
    for (let y = 0; y < part.height; y++) {
      for (let x = 0; x < part.width; x++) {
        const from = (y * part.width + x) * 4
        const added = (letters[from + 3]! / 255) * opacity
        if (!added) continue
        const at = (part.y + y) * frame.width + part.x + x
        const under = data[at * 4 + 3]! / 255
        const alpha = added + under * (1 - added)
        for (let c = 0; c < 3; c++) {
          const below = data[at * 4 + c]! / 255
          const over = letters[from + c]! / 255
          const color = over + (mix(below, over) - over) * under
          data[at * 4 + c] = ((color * added + below * under * (1 - added)) / alpha) * 255
        }
        data[at * 4 + 3] = alpha * 255
        coverage[at] = (added + (coverage[at]! / 255) * (1 - added)) * 255
      }
    }
  }
  return { frame: { width: frame.width, height: frame.height, data }, coverage }
}
