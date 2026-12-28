import {
  blend,
  createCellGrid,
  eachTone,
  noMarks,
  setCell,
  zones,
  type CellContext,
  type CellGrid,
  type Painter,
  type Param,
  type Params,
  type Rgb,
  type StyleEffect,
  type Tone,
} from '../../engine'

export const columnsParam = (value: number): Param => ({
  id: 'columns',
  label: 'Columns',
  type: 'number',
  default: value,
  min: 24,
  max: 320,
  step: 1,
  integer: true,
  primary: true,
})

export const invertParam: Param = { id: 'invert', label: 'Invert', type: 'boolean', default: false, primary: true }

export const ratioParam = (id: string, label: string, value: number, min: number, max: number): Param => ({
  id,
  label,
  type: 'number',
  default: value,
  min,
  max,
  primary: true,
})

/** Grid of `columns` cells across, `perColumn` rows for every square of that width. */
export const squareGrid = (columns: number, aspect: number, perColumn = 1) => ({
  columns,
  rows: Math.max(1, Math.round(columns * aspect * perColumn)),
})

/** Values of a cell from its tone: the index, then a color per plane. */
export type Mark = readonly [index: number, ...colors: Rgb[]]

/** Strength of a cell as the index its passes read. */
export const level = (strength: number): number => Math.round(strength * 255)

export interface ToneCells {
  planes?: number
  glyphs?: readonly string[]
  /** Blend neighboring tones, for marks large enough to shimmer on fine texture. */
  antialias?: boolean
  /** Whether a mark shows at all. By default every one does, except a space. */
  draws?: (mark: Mark) => boolean
}

/** Whether a color is that of the sheet the marks are on, in which they do not show. */
export function isBlank(painter: Painter, color: Rgb): boolean {
  const sheet = painter.paint([0, 0, 0], 0, 0)
  return color.every((channel, i) => channel === sheet[i])
}

/** One mark per sample of the photo at the grid's size. Undefined leaves the cell empty. */
export function toneCells(
  { columns, rows, painter, params, sample }: CellContext,
  { planes = 1, glyphs = [], antialias = false, draws = ([index]) => glyphs[index] !== ' ' }: ToneCells,
  mark: (tone: Tone) => Mark | undefined,
): CellGrid {
  const grid = createCellGrid(columns, rows, glyphs, planes)
  const strength = noMarks(columns * rows)
  const unseen = noMarks(columns * rows)
  eachTone(
    sample(columns, rows, antialias),
    painter,
    (tone) => {
      const value = mark(tone)
      if (value) {
        const [index, ...colors] = value
        setCell(grid, tone.cell, index, tone.alpha, ...colors)
        // Coverage chooses among the marks that show, so that its share is of what is seen.
        const among = draws(value) ? strength : unseen
        among[tone.cell] = tone.strength
      }
    },
    params.invert === true,
  )
  grid.marks = { strength, unseen }
  return grid
}

/** The strength of mark in each zone of each cell, row by row, for matching characters by shape. */
export function zoneStrengths({ columns, rows, painter, params, sample }: CellContext): (cell: number) => Float32Array {
  const across = columns * zones
  const strengths = new Float32Array(across * rows * zones)
  eachTone(
    sample(across, rows * zones),
    painter,
    ({ cell, strength }) => (strengths[cell] = strength),
    params.invert === true,
  )
  const own = new Float32Array(zones * zones)
  return (cell) => {
    const left = (cell % columns) * zones
    const top = Math.floor(cell / columns) * zones
    for (let z = 0; z < own.length; z++) {
      own[z] = strengths[(top + Math.floor(z / zones)) * across + left + (z % zones)]!
    }
    return own
  }
}

export const glyphsOf = (style: { characters?(params: Params): string }, params: Params): string[] => [
  ...(style.characters?.(params) ?? ''),
]

/**
 * Declarations the style passes share. Coverage of a shape is that of the pixel around a
 * position, so edges are smooth at every size.
 */
export const shapes = `
vec2 cellSize() { return u_size / vec2(u_grid); }
ivec2 cellAt(vec2 position) { return clamp(ivec2(floor(position / cellSize())), ivec2(0), u_grid - 1); }
bool inGrid(ivec2 cell) { return all(greaterThanEqual(cell, ivec2(0))) && all(lessThan(cell, u_grid)); }
float strengthOf(ivec2 cell) { return float(cellIndex(cell)) / 255.0; }
/** The glyph from a finer level of the atlas, which keeps small characters as crisp as drawn text. */
float crispGlyph(uint index, vec2 inCell) {
  float level = max(0.0, log2(float(textureSize(u_atlas, 0).x) * float(u_grid.x) / u_size.x) - 0.6);
  return textureLod(u_atlas, vec3(inCell, float(index)), level).r;
}

vec4 over(vec4 under, vec3 color, float alpha) {
  float total = alpha + under.a * (1.0 - alpha);
  return total > 0.0 ? vec4((color * alpha + under.rgb * under.a * (1.0 - alpha)) / total, total) : vec4(0.0);
}
float rect(vec2 point, vec2 low, vec2 high) {
  vec2 inside = clamp(min(high, point + 0.5) - max(low, point - 0.5), 0.0, 1.0);
  return inside.x * inside.y;
}
float disc(vec2 point, vec2 center, float radius) {
  return clamp(radius + 0.5 - distance(point, center), 0.0, 1.0);
}
/** Distance outside the edge from a to b of a shape drawn clockwise on screen. */
float edge(vec2 point, vec2 a, vec2 b) {
  vec2 along = normalize(b - a);
  return dot(point - a, vec2(along.y, -along.x));
}
float quad(vec2 point, vec2 a, vec2 b, vec2 c, vec2 d) {
  float outside = max(max(edge(point, a, b), edge(point, b, c)), max(edge(point, c, d), edge(point, d, a)));
  return clamp(0.5 - outside, 0.0, 1.0);
}
`

/** More rows than this add nothing at the largest size, and make text and SVG output huge. */
const mostRows = 8192

export type Style = Omit<StyleEffect, 'kind' | 'passes'> & {
  shader: string
  /** Color planes its cells have, when more than one. */
  planes?: number
  /** Whether tone shows in the color of its marks and not in their amount. */
  solid?: boolean
}

/**
 * Paints the photo's colors, or those detected in it, as on a film negative. Turning over
 * lightness alone would keep the hues, and so give people another skin color.
 */
function negative(painter: Painter): Painter {
  if (!painter.photo) return painter
  const background = painter.paint([0, 0, 0], 0, 0)
  return {
    ...painter,
    paint: (cell, coverage, strength, tint = 0) => {
      const [r, g, b] = painter.paint(cell, 1, strength, -tint)
      return blend(background, [255 - r, 255 - g, 255 - b], coverage)
    },
  }
}

export const style = ({ shader, planes = 1, solid = false, ...definition }: Style): StyleEffect => ({
  kind: 'style',
  ...definition,
  // The photo color modes ignore strength, so a solid style would look the same inverted.
  cells: (context) =>
    definition.cells(solid && context.params.invert === true ? { ...context, painter: negative(context.painter) } : context),
  // A grid beyond the limits gets fewer columns, so that its cells keep their shape.
  grid: (params, aspect, limit = Infinity) => {
    const most = Math.min(mostRows, Math.floor(limit / planes))
    let columns = params.columns as number
    let grid = definition.grid(params, aspect)
    while ((grid.rows > most || grid.columns > limit) && columns > 1) {
      const share = Math.min(most / grid.rows, limit / grid.columns)
      columns = Math.max(1, Math.min(columns - 1, Math.floor(columns * share)))
      grid = definition.grid({ ...params, columns }, aspect)
    }
    return grid
  },
  passes: [{ shader: shapes + shader }],
})
