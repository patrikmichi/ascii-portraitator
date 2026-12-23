import { shapeMatcher, type Param, type Params, type StyleEffect } from '../../engine'
import { columnsParam, glyphsOf, invertParam, style, toneCells, zoneStrengths } from './common'

/** Character sets from the lightest mark to the densest. */
const sets = [
  { value: 'standard', label: 'Standard', characters: ' .,:;-+=*%#@' },
  { value: 'detailed', label: 'Detailed', characters: ' .\'`^",:;Il!i><~+_-?][}{1)(|tfjrxnuvczXYUJCLQ0OZmwqpdbkhao*#MW&8%B@$' },
  { value: 'simple', label: 'Simple', characters: ' .:+#' },
  { value: 'digits', label: 'Digits', characters: ' 1742356908' },
  { value: 'blocks', label: 'Shades', characters: ' ░▒▓█' },
] as const

const params: Param[] = [
  columnsParam(168),
  {
    id: 'set',
    label: 'Character set',
    type: 'choice',
    default: 'standard',
    options: sets.map(({ value, label }) => ({ value, label })),
    primary: true,
  },
  { id: 'custom', label: 'Custom characters, light to dense', type: 'text', default: '', maxLength: 64, primary: true },
  invertParam,
]

const characters = ({ set, custom }: Params): string =>
  (custom as string) || sets.find((each) => each.value === set)!.characters

export const ascii: StyleEffect = style({
  id: 'ascii',
  label: 'ASCII',
  params,
  // Characters are taller than wide.
  grid: ({ columns }, aspect) => ({
    columns: columns as number,
    rows: Math.max(1, Math.round(((columns as number) * aspect * 2) / 3)),
  }),
  characters,
  // The character whose shape is nearest to the cell's, among those about as dense as its tone.
  cells: (context) => {
    const glyphs = glyphsOf({ characters }, context.params)
    const last = glyphs.length - 1
    const match = shapeMatcher(context.shapes())
    const zoned = zoneStrengths(context)
    return toneCells(context, { glyphs }, ({ cell, color, coverage, strength, noise }) => [
      match(zoned(cell), Math.min(last, Math.floor(strength * last + noise))),
      context.painter.paint(color, coverage, (0.66 + 0.34 * strength) * coverage, 0.14),
    ])
  },
  shader: `
vec4 effect(vec2 position) {
  ivec2 cell = cellAt(position);
  if (cellCoverage(cell) == 0.0) return vec4(0.0);
  return vec4(cellColor(cell, 0), crispGlyph(cellIndex(cell), position / cellSize() - vec2(cell)));
}`,
})
