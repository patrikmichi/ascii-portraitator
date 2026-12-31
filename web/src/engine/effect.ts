import type { Bitmap } from './bitmap'
import type { Painter } from './color'
import { sameValue, type Curve } from './curve'
import type { CellGrid } from './grid'
import type { Time } from './motion'

/** A place in a picture, as shares of its width and height, each from 0 to 1. */
export type Place = readonly [x: number, y: number]
export type ParamValue = number | string | boolean | Curve | Place
export type Params = Readonly<Record<string, ParamValue>>

/** One setting of an effect. Controls, validation, presets and the command line are built from it. */
export type Param = {
  id: string
  label: string
  /** Shown with the effect; the others are under "More settings". */
  primary?: boolean
  /** A rate a second at which the effect moves, 0 for still. An effect has at most one. */
  motion?: boolean
  /**
   * Left out of a recipe at its default, so that a recipe that does not use the setting is written
   * as it was before the effect had it, and older copies of the app still read it.
   */
  leftOut?: boolean
} & (
  | { type: 'number'; default: number; min: number; max: number; step?: number; integer?: boolean; maxText?: string }
  | { type: 'choice'; default: string; options: readonly { value: string; label: string }[] }
  | { type: 'boolean'; default: boolean }
  | { type: 'color'; default: string }
  | { type: 'text'; default: string; maxLength: number }
  | { type: 'curve'; default: Curve }
  | { type: 'point'; default: Place }
)

/** The value of every setting of a schema, those a recipe leaves out included. */
export const allParams = (schema: readonly Param[], params: Params): Params =>
  schema.every((param) => param.id in params) ? params : { ...Object.fromEntries(schema.map((param) => [param.id, param.default])), ...params }

/** `params` with one setting changed, as a recipe holds them. */
export function withParam(schema: readonly Param[], params: Params, id: string, value: ParamValue): Params {
  const { [id]: _, ...rest } = params
  const param = schema.find((each) => each.id === id)
  return param?.leftOut && sameValue(value, param.default) ? rest : { ...params, [id]: value }
}

export interface PassInput {
  params: Params
  /** The cropped photo. Adjustments see it before any of them has been applied. */
  frame: Bitmap
}

/**
 * One full-image draw. `shader` is GLSL that defines `vec4 effect(vec2 position)`, where
 * position is in pixels of the whole image, and may use the declarations in `shaders.ts`.
 * Number, boolean, choice and color params arrive as uniforms named `u_<id>`: a float, a
 * float 0 or 1, the float index of the option, and a vec3. A point is a vec2. Curve and text params do not: a pass
 * that needs them makes its own uniforms.
 */
export interface Pass {
  shader: string
  /** The farthest distance the pass reads, as a share of the image's longest edge. */
  reach?(params: Params): number
  /**
   * The pass reads `reducedPixel`, a copy of the effect's whole input, which a tile cannot hold.
   * `true` is a small copy; a number is the copy's longest edge. Post effects only.
   */
  reduced?: boolean | number
  /** Further float or vector uniforms. */
  uniforms?(input: PassInput): Record<string, number | readonly number[]>
}

interface Definition {
  id: string
  label: string
  params: readonly Param[]
  passes: readonly Pass[]
}

/**
 * Changes the photo before the style samples it. A recipe holds the params of all adjustments
 * in one object, so their ids are unique across adjustments. At its defaults an adjustment
 * must not change the photo. Alpha is kept whatever the passes return.
 */
export interface AdjustEffect extends Definition {
  kind: 'adjust'
  /**
   * A change of the photo's light that the styles must show. Their tones are stretched over the
   * range of the photo without it, or the stretch would take it back.
   */
  light?: boolean
  /**
   * In place of passes: GLSL that changes `color.rgb`, with the numeric params as uniforms. It may
   * take a color past white or below black. Those of adjustments that follow one another run in
   * one pass, which clamps after the last, so a later one can bring back what an earlier one
   * pushed out.
   */
  tone?: string
}

export interface CellContext {
  params: Params
  columns: number
  rows: number
  seed: number
  /** How far into its repeat a moving style is, 0 to below 1. Left out or 0 when still. */
  cycle?: number
  painter: Painter
  /**
   * How much of each zone each character of the style covers in the recipe's font, for
   * `shapeMatcher`.
   */
  shapes(): Float32Array
  /**
   * Averages the adjusted photo over a grid of any size, for example several samples per
   * cell. `antialias` also blends neighboring tones.
   */
  sample(columns: number, rows: number, antialias?: boolean): Samples
}

export interface Samples extends Bitmap {
  /** The same samples of the photo without its changes of light, whose range the tones are stretched over. */
  tonesOf?: Bitmap
}

/** Draws the photo as a grid of cells. Its passes read the grid and draw the layer over the backdrop. */
export interface StyleEffect extends Definition {
  kind: 'style'
  /**
   * Grid size for an image whose height is `aspect` times its width. The color planes one above
   * the other may have at most `limit` rows, the largest texture there is.
   */
  grid(params: Params, aspect: number, limit?: number): { columns: number; rows: number }
  /** Characters that cell indices stand for. Empty or missing when cells hold tones. */
  characters?(params: Params): string
  /** Number of detected colors used in the "photo" color mode, which otherwise keeps each cell's own. */
  swatches?(params: Params): number
  cells(context: CellContext): CellGrid
}

/** Changes the finished image. Post effects run in the order they are registered in. */
export interface PostEffect extends Definition {
  kind: 'post'
  /** False when the effect cannot be limited to the subject or the background. */
  scoped?: boolean
  /**
   * Whether the effect moves or spreads what is in the picture. The coverage of a text under it
   * then goes through it too, so it must not read the picture to choose where alpha goes.
   */
  moves?: boolean
  /** Whether the effect draws around the subject, which a transparent image then keeps. */
  spills?(params: Params): boolean
}

/**
 * Moves the marks of a style. Its passes run over each layer before the backdrop is added, and
 * only while its rate is above 0 and a phase is drawn.
 */
export interface MotionEffect extends Definition {
  kind: 'motion'
  /** What the passes do to the marks, told of a style's cells, for output that is made of those. */
  cells?(grid: CellGrid, params: Params, time: Time, seed: number): CellGrid
}

export type Effect = AdjustEffect | StyleEffect | PostEffect | MotionEffect

export interface Registry {
  adjustments: readonly AdjustEffect[]
  styles: readonly StyleEffect[]
  post: readonly PostEffect[]
  motion: readonly MotionEffect[]
}

function unique(ids: readonly string[], what: string): void {
  const repeated = ids.find((id, index) => ids.indexOf(id) !== index)
  if (repeated !== undefined) throw new Error(`${what} "${repeated}" is registered twice`)
}

export function createRegistry(effects: readonly Effect[]): Registry {
  const registry: Registry = {
    adjustments: effects.filter((effect) => effect.kind === 'adjust'),
    styles: effects.filter((effect) => effect.kind === 'style'),
    post: effects.filter((effect) => effect.kind === 'post'),
    motion: effects.filter((effect) => effect.kind === 'motion'),
  }
  unique(effects.map((effect) => effect.id), 'effect')
  unique(registry.adjustments.flatMap((effect) => effect.params.map((param) => param.id)), 'adjustment param')
  for (const effect of effects) unique(effect.params.map((param) => param.id), `${effect.id} param`)
  return registry
}
