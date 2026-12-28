/** The texts of a picture as pixels, rasterized from their outlines a tile at a time. */
import type { Font } from 'opentype.js'
import { RecipeError, type Text } from './recipe'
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

/**
 * The texts that leave a mark, with their fonts, which must hold every letter: a missing one is
 * refused by name before anything is drawn.
 */
export function loadLettering(texts: readonly Text[] = []): Promise<Lettering[]> {
  const seen = texts.filter((text) => !text.hidden && text.opacity > 0 && text.content.trim())
  return Promise.all(
    seen.map(async (text) => {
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
