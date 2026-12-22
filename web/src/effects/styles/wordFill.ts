import type { Params, StyleEffect } from '../../engine'
import { columnsParam, glyphsOf, invertParam, ratioParam, style, toneCells } from './common'
import { textGrid } from './textGrid'

const usual = 'portrait'

/** The text as it repeats, with a space before it starts again. */
const run = ({ words }: Params): string[] => [...`${(words as string).replace(/\s+/g, ' ').trim() || usual} `]

/** A letter in another case, unless that takes more than one character. */
const cased = (letter: string, upper: boolean): string => {
  const other = upper ? letter.toUpperCase() : letter.toLowerCase()
  return [...other].length === 1 ? other : letter
}

const characters = (params: Params): string =>
  [...new Set([' ', ...run(params).flatMap((letter) => [cased(letter, false), cased(letter, true)])])].join('')

export const wordFill: StyleEffect = style({
  id: 'word-fill',
  label: 'Word fill',
  params: [
    columnsParam(84),
    { id: 'words', label: 'Words', type: 'text', default: usual, maxLength: 64, primary: true },
    ratioParam('weight', 'Weight by tone', 0.7, 0, 1),
    invertParam,
  ],
  grid: textGrid,
  characters,
  // The words run through the subject in reading order. Strong tones get capitals.
  cells: (context) => {
    const glyphs = glyphsOf({ characters }, context.params)
    const letters = run(context.params)
    let next = 0
    return toneCells(context, { glyphs }, ({ color, coverage, strength }) => {
      const letter = cased(letters[next++ % letters.length]!, strength > 0.58)
      return [glyphs.indexOf(letter), context.painter.paint(color, coverage, strength ** 1.5 * coverage, 0.12)]
    })
  },
  // Letters of strong tones are drawn heavier, those of weak tones thinner.
  shader: `
uniform float u_weight;
vec4 effect(vec2 position) {
  ivec2 cell = cellAt(position);
  if (cellCoverage(cell) == 0.0) return vec4(0.0);
  vec2 q = position / cellSize() - vec2(cell);
  vec3 color = cellColor(cell, 0);
  float light = dot(color, vec3(0.2126, 0.7152, 0.0722));
  uint index = cellIndex(cell);
  float heavy = clamp((abs(light - 0.5) - 0.1) * 2.5, 0.0, 1.0);
  float shift = (u_weight * heavy) * 0.06;
  float ink = crispGlyph(index, q);
  if (shift > 0.0) {
    ink = max(ink, max(crispGlyph(index, q - vec2(shift, 0.0)), crispGlyph(index, q + vec2(shift, 0.0))));
  }
  return vec4(color, ink);
}`,
})
