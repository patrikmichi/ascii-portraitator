/** The part of opentype.js that is used here. The package brings no types of its own. */
declare module 'opentype.js' {
  export type PathCommand =
    | { type: 'M' | 'L'; x: number; y: number }
    | { type: 'Q'; x1: number; y1: number; x: number; y: number }
    | { type: 'C'; x1: number; y1: number; x2: number; y2: number; x: number; y: number }
    | { type: 'Z' }

  export interface Glyph {
    index: number
    advanceWidth?: number
    /** The outline with its baseline at `y`, y running down. */
    getPath(x: number, y: number, fontSize: number): { commands: readonly PathCommand[] }
  }

  export interface Font {
    unitsPerEm: number
    ascender: number
    descender: number
    charToGlyph(character: string): Glyph
    /** 0 for a character the font has no glyph for. */
    charToGlyphIndex(character: string): number
    /** In font units, from the `GPOS` or `kern` table. */
    getKerningValue(left: Glyph, right: Glyph): number
  }

  export function parse(buffer: ArrayBuffer): Font
}
