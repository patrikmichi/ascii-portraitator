/** Where the letters of a text lie in a picture of a given size. */
import type { Font, PathCommand } from 'opentype.js'
import type { Text } from './recipe'

export interface PictureSize {
  width: number
  height: number
}

/** The box of a text in picture pixels: its lines, without what letters or outlines reach past them. */
export interface TextBox {
  /** The centre, which the box turns about. */
  x: number
  y: number
  width: number
  height: number
  /** Clockwise, in degrees. */
  rotation: number
  /** Top left, top right, bottom right and bottom left of the box as it is turned. */
  corners: readonly (readonly [number, number])[]
}

export interface TextLayout {
  box: TextBox
  /** SVG path data of the letters, about the centre of the box and before it is turned. */
  path: string
  /** Width of the outline around the letters in pixels, 0 without one. */
  outline: number
}

const segmenter = new Intl.Segmenter()

/**
 * The letters of a text that its font cannot draw, each once. A combining mark that no
 * composed character holds counts as one: the outlines are placed without mark positioning.
 */
export function missingLetters(content: string, font: Font): string[] {
  const missing = new Set<string>()
  for (const { segment } of segmenter.segment(content.normalize('NFC').replace(/\n/g, ''))) {
    const lacking = /\p{M}/u.test(segment) || [...segment].some((each) => !font.charToGlyphIndex(each))
    if (lacking) missing.add(segment)
  }
  return [...missing]
}

/** A text as a message calls it: by its first words. */
export function textName(content: string): string {
  const flat = content.trim().replace(/\s+/g, ' ')
  const letters = [...flat]
  return letters.length > 24 ? `"${letters.slice(0, 24).join('').trimEnd()}…"` : `"${flat}"`
}

const round = (value: number) => Math.round(value * 100) / 100

function pathData(commands: readonly PathCommand[]): string {
  return commands
    .map((each) => {
      if (each.type === 'Z') return 'Z'
      const points = [round(each.x), round(each.y)]
      if (each.type === 'Q') points.unshift(round(each.x1), round(each.y1))
      if (each.type === 'C') points.unshift(round(each.x1), round(each.y1), round(each.x2), round(each.y2))
      return each.type + points.join(' ')
    })
    .join('')
}

/**
 * Sets a text in a picture: kerned, without ligatures, the lines aligned within the widest of
 * them and the whole centred on its position.
 */
export function layoutText(text: Text, picture: PictureSize, font: Font): TextLayout {
  const size = text.size * Math.min(picture.width, picture.height)
  const scale = size / font.unitsPerEm
  const lines = text.content.split('\n').map((line) => {
    let width = 0
    const glyphs = [...line].map((character) => font.charToGlyph(character))
    const set = glyphs.map((glyph, i) => {
      if (i) width += font.getKerningValue(glyphs[i - 1]!, glyph) * scale + text.letterSpacing * size
      const x = width
      width += (glyph.advanceWidth ?? 0) * scale
      return { glyph, x }
    })
    return { set, width }
  })

  const width = Math.max(0, ...lines.map((line) => line.width))
  const lineHeight = text.lineHeight * size
  const height = lines.length * lineHeight
  // The letters sit in the middle of their line, as CSS sets them.
  const baseline = (lineHeight - (font.ascender - font.descender) * scale) / 2 + font.ascender * scale
  const share = { left: 0, center: 0.5, right: 1 }[text.align]
  const path = lines
    .flatMap((line, i) => {
      const left = -width / 2 + (width - line.width) * share
      const y = -height / 2 + i * lineHeight + baseline
      return line.set.map(({ glyph, x }) => pathData(glyph.getPath(left + x, y, size).commands))
    })
    .join('')

  const x = text.x * picture.width
  const y = text.y * picture.height
  const angle = (text.rotation * Math.PI) / 180
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)]
  const corners = [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ].map(([across, down]) => {
    const [dx, dy] = [(across! * width) / 2, (down! * height) / 2]
    return [x + dx * cos - dy * sin, y + dx * sin + dy * cos] as const
  })

  return {
    box: { x, y, width, height, rotation: text.rotation, corners },
    path,
    outline: text.outline ? text.outline.width * size : 0,
  }
}

/** Where a text lies on a picture, for picking, moving and turning it without drawing. */
export const textBox = (text: Text, picture: PictureSize, font: Font): TextBox => layoutText(text, picture, font).box
