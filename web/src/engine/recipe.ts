import { normalizeColor, palettes, type ColorMode, type Colors } from './color'
import { curvePoints, type Curve, type CurvePoint } from './curve'
import type { Param, Params, ParamValue, Registry } from './effect'
import { fonts, type FontId } from './font'
import { usualIntensity, type Intensity } from './tone'

export type Backdrop = 'palette' | 'transparent' | 'original' | 'blurred' | 'color' | 'gradient' | 'picture'
export type Scope = 'all' | 'subject' | 'background'
export type Blend = 'normal' | 'multiply' | 'screen' | 'overlay' | 'soft-light' | 'color-dodge' | 'difference'

export const colorModes: readonly ColorMode[] = ['palette', 'photo', 'photo-palette']
export const backdrops: readonly Backdrop[] = ['palette', 'transparent', 'original', 'blurred', 'color', 'gradient', 'picture']
export const scopes: readonly Scope[] = ['all', 'subject', 'background']
export const blends: readonly Blend[] = ['normal', 'multiply', 'screen', 'overlay', 'soft-light', 'color-dodge', 'difference']

export interface PostStep {
  id: string
  scope: Scope
  params: Params
}

/** How many layers a recipe holds above its own style. */
export const maxLayers = 3
const longestName = 40

/** A style drawn over what is below it. Between its marks the layers below show. */
export interface Layer {
  name?: string
  style: { id: string; params: Params }
  font: FontId
  intensity: Intensity
  /**
   * The colors of the style's marks. `background` is not painted behind them: a style uses it
   * only inside its marks and to choose their colors.
   */
  color: Colors & { count: number }
  /**
   * `subject` draws the subject alone and may reach past its edge. `background` and `all` take
   * the whole photo. Without a cutout, `subject` and `all` cover everything and `background`
   * is not drawn.
   */
  area: Scope
  opacity: number
  /** How the layer mixes with what is below it. */
  blend: Blend
  hidden: boolean
}

/** A look without a photo. */
export interface Recipe {
  version: 1
  adjust: Params
  faceDetail: number
  /** The font of the styles that draw characters. */
  font: FontId
  style: { id: string; params: Params }
  /** How strongly the style takes the picture. */
  intensity: Intensity
  color: Colors & { count: number }
  /**
   * The color under every backdrop: the look color backdrop itself, and what shows through the
   * others. Left out when it is `color.background`, which the bottom layer's marks are made for.
   */
  ground?: string
  backdrop: Backdrop
  /** How blurred the blurred backdrop is, 1 being the usual. */
  backdropSoftness: number
  /** How much of a backdrop other than the look's color covers it, 0 to 1. */
  backdropOpacity: number
  /** The color of the `color` backdrop. */
  backdropColor: string
  /** `angle` in degrees as in CSS, which a radial gradient does without. */
  backdropGradient: { from: string; to: string; angle: number; shape: 'linear' | 'radial' }
  /** How the `picture` backdrop lays the picture passed with the photo. */
  backdropPicture: { fit: 'cover' | 'contain'; softness: number }
  /** How much of the style covers the backdrop, 0 to 1. */
  styleOpacity: number
  /** How the style mixes with the backdrop. A transparent image has none to mix with. */
  blend: Blend
  post: readonly PostStep[]
  seed: number
  /**
   * Layers above the recipe's own style, which is the bottom one and has its opacity and blend
   * mode in `styleOpacity` and `blend`. Left out, like the three below, at its default.
   */
  layers?: readonly Layer[]
  /** The bottom layer's `area`, `subject` by default. */
  area?: Scope
  /** Whether the bottom layer is left out of the picture. */
  hidden?: boolean
  /** The bottom layer's name. */
  name?: string
}

export class RecipeError extends Error {
  /** Path of the rejected value, for example `style.params.columns`. */
  readonly field: string

  constructor(field: string, problem: string) {
    super(`${field}: ${problem}`)
    this.name = 'RecipeError'
    this.field = field
  }
}

type Fields = Record<string, unknown>

function object(value: unknown, field: string, keys: readonly string[]): Fields {
  if (value === undefined) return {}
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new RecipeError(field, 'must be an object')
  }
  const unknown = Object.keys(value).find((key) => !keys.includes(key))
  if (unknown !== undefined) {
    throw new RecipeError(field === 'recipe' ? unknown : `${field}.${unknown}`, 'is not a known field')
  }
  return value as Fields
}

/** The default stands in for a field that is left out, never for one that is null. */
const or = (value: unknown, fallback: unknown): unknown => (value === undefined ? fallback : value)

function number(value: unknown, field: string, min: number, max: number, integer = false): number {
  if (typeof value !== 'number' || !(value >= min && value <= max) || (integer && !Number.isInteger(value))) {
    throw new RecipeError(field, `must be ${integer ? 'a whole number' : 'a number'} from ${min} to ${max}`)
  }
  return value
}

function choice<T extends string>(value: unknown, field: string, choices: readonly T[]): T {
  const found = choices.find((each) => each === value)
  if (found === undefined) throw new RecipeError(field, `must be one of ${choices.join(', ')}`)
  return found
}

function color(value: unknown, field: string): string {
  const normalized = typeof value === 'string' ? normalizeColor(value) : undefined
  if (normalized === undefined) throw new RecipeError(field, 'must be a hex color such as #2C0842')
  return normalized
}

function curve(value: unknown, field: string): Curve {
  const { min, max, gap } = curvePoints
  if (!Array.isArray(value) || value.length < min || value.length > max) {
    throw new RecipeError(field, `must be a list of ${min} to ${max} points, each [x, y]`)
  }
  // Not `map`, which would pass over a hole in the list.
  return Array.from(value, (point: unknown, i): CurvePoint => {
    const at = `${field}[${i}]`
    if (!Array.isArray(point) || point.length !== 2) throw new RecipeError(at, 'must be a point [x, y]')
    const x = number(point[0], `${at}[0]`, 0, 255)
    if (i && !(x - (value[i - 1] as number[])[0]! >= gap)) {
      throw new RecipeError(`${at}[0]`, `must be above the x of the point before by at least ${gap}`)
    }
    return [x, number(point[1], `${at}[1]`, 0, 255)]
  })
}

function paramValue(param: Param, value: unknown, field: string): ParamValue {
  if (value === undefined) return param.default
  switch (param.type) {
    case 'number':
      return number(value, field, param.min, param.max, param.integer)
    case 'choice':
      return choice(
        value,
        field,
        param.options.map((option) => option.value),
      )
    case 'boolean':
      if (typeof value !== 'boolean') throw new RecipeError(field, 'must be true or false')
      return value
    case 'color':
      return color(value, field)
    case 'text':
      if (typeof value !== 'string' || [...value].length > param.maxLength) {
        throw new RecipeError(field, `must be text of at most ${param.maxLength} characters`)
      }
      return value
    case 'curve':
      return curve(value, field)
  }
}

function params(schema: readonly Param[], value: unknown, field: string): Params {
  const given = object(
    value,
    field,
    schema.map((param) => param.id),
  )
  return Object.fromEntries(schema.map((param) => [param.id, paramValue(param, given[param.id], `${field}.${param.id}`)]))
}

function colors(value: unknown, field = 'color'): Recipe['color'] {
  const given = object(value, field, ['mode', 'background', 'ink', 'accent', 'count'])
  const mode = choice(or(given.mode, 'palette'), `${field}.mode`, colorModes)
  const preset =
    mode === 'palette' ? palettes['white-on-purple'] : { background: '#18181B', ink: '#FFFFFF', accent: undefined }
  // A preset's accent belongs to its own background and ink.
  const own = given.background !== undefined || given.ink !== undefined
  const accent = or(given.accent, own ? undefined : preset.accent)
  return {
    mode,
    background: color(or(given.background, preset.background), `${field}.background`),
    ink: color(or(given.ink, preset.ink), `${field}.ink`),
    ...(accent === undefined ? {} : { accent: color(accent, `${field}.accent`) }),
    count: number(or(given.count, 8), `${field}.count`, 2, 16, true),
  }
}

function gradient(value: unknown): Recipe['backdropGradient'] {
  const given = object(value, 'backdropGradient', ['from', 'to', 'angle', 'shape'])
  return {
    from: color(or(given.from, '#000000'), 'backdropGradient.from'),
    to: color(or(given.to, '#FFFFFF'), 'backdropGradient.to'),
    angle: number(or(given.angle, 180), 'backdropGradient.angle', 0, 360),
    shape: choice(or(given.shape, 'linear'), 'backdropGradient.shape', ['linear', 'radial']),
  }
}

function picture(value: unknown): Recipe['backdropPicture'] {
  const given = object(value, 'backdropPicture', ['fit', 'softness'])
  return {
    fit: choice(or(given.fit, 'cover'), 'backdropPicture.fit', ['cover', 'contain']),
    softness: number(or(given.softness, 0), 'backdropPicture.softness', 0, 1),
  }
}

function intensity(value: unknown, field = 'intensity'): Intensity {
  const given = object(value, field, ['brightness', 'contrast', 'coverage'])
  return {
    brightness: number(or(given.brightness, usualIntensity.brightness), `${field}.brightness`, -1, 1),
    contrast: number(or(given.contrast, usualIntensity.contrast), `${field}.contrast`, -1, 1),
    coverage: number(or(given.coverage, usualIntensity.coverage), `${field}.coverage`, 0, 1),
  }
}

function postSteps(value: unknown, registry: Registry): PostStep[] {
  if (value === undefined) return []
  if (!Array.isArray(value)) throw new RecipeError('post', 'must be a list')
  const steps = new Map<string, PostStep>()
  value.forEach((entry: unknown, i) => {
    const field = `post[${i}]`
    const given = object(entry, field, ['id', 'scope', 'params'])
    const effect = registry.post.find((each) => each.id === given.id)
    if (!effect) throw new RecipeError(`${field}.id`, `unknown post effect ${JSON.stringify(given.id)}`)
    if (steps.has(effect.id)) throw new RecipeError(`${field}.id`, `${effect.id} is already listed`)
    const scope = choice(or(given.scope, 'all'), `${field}.scope`, effect.scoped === false ? ['all'] : scopes)
    steps.set(effect.id, { id: effect.id, scope, params: params(effect.params, given.params, `${field}.params`) })
  })
  return registry.post.flatMap((effect) => steps.get(effect.id) ?? [])
}

function style(value: unknown, field: string, registry: Registry): Recipe['style'] {
  const given = object(value, field, ['id', 'params'])
  const effect = registry.styles.find((each) => each.id === given.id)
  if (!effect) throw new RecipeError(`${field}.id`, `unknown style ${JSON.stringify(given.id)}`)
  return { id: effect.id, params: params(effect.params, given.params, `${field}.params`) }
}

const font = (value: unknown, field: string): FontId =>
  choice(
    or(value, fonts[0].id),
    field,
    fonts.map((each) => each.id),
  )

function name(value: unknown, field: string): string | undefined {
  if (value === undefined) return
  if (typeof value !== 'string' || [...value].length > longestName) {
    throw new RecipeError(field, `must be text of at most ${longestName} characters`)
  }
  return value
}

function flag(value: unknown, field: string): boolean {
  if (typeof value !== 'boolean') throw new RecipeError(field, 'must be true or false')
  return value
}

function layer(value: unknown, field: string, registry: Registry): Layer {
  const keys = ['name', 'style', 'font', 'intensity', 'color', 'area', 'opacity', 'blend', 'hidden']
  const given = object(value, field, keys)
  const named = name(given.name, `${field}.name`)
  return {
    ...(named !== undefined && { name: named }),
    style: style(given.style, `${field}.style`, registry),
    font: font(given.font, `${field}.font`),
    intensity: intensity(given.intensity, `${field}.intensity`),
    color: colors(given.color, `${field}.color`),
    area: choice(or(given.area, 'subject'), `${field}.area`, scopes),
    opacity: number(or(given.opacity, 1), `${field}.opacity`, 0, 1),
    blend: choice(or(given.blend, 'normal'), `${field}.blend`, blends),
    hidden: flag(or(given.hidden, false), `${field}.hidden`),
  }
}

/** The fields of layers that a recipe holds: those away from their defaults. */
function layered(recipe: Fields, registry: Registry): Pick<Recipe, 'layers' | 'area' | 'hidden' | 'name'> {
  const list = or(recipe.layers, [])
  if (!Array.isArray(list) || list.length > maxLayers) {
    throw new RecipeError('layers', `must be a list of at most ${maxLayers} layers`)
  }
  const layers = Array.from(list, (each: unknown, i) => layer(each, `layers[${i}]`, registry))
  const area = choice(or(recipe.area, 'subject'), 'area', scopes)
  const named = name(recipe.name, 'name')
  return {
    ...(layers.length && { layers }),
    ...(area !== 'subject' && { area }),
    ...(flag(or(recipe.hidden, false), 'hidden') && { hidden: true }),
    ...(named !== undefined && { name: named }),
  }
}

export interface LayerStatus {
  /** 0 for the recipe's own style, then the place in `layers` counted from 1. */
  index: number
  layer: Layer
  /** Why the layer is not drawn. */
  omitted?: 'hidden' | 'no cutout'
}

/** The color under the backdrops. */
export const groundOf = ({ ground, color }: Recipe): string => ground ?? color.background

/** Whether a layer shows in the picture: it is drawn, and not at opacity 0. */
export const shows = ({ omitted, layer }: LayerStatus): boolean => !omitted && layer.opacity > 0

/** Every layer of a recipe from the bottom up, and whether it is drawn with this photo. */
export function layersOf(recipe: Recipe, { mask }: { mask?: unknown }): LayerStatus[] {
  const { name, style, font, intensity, color, area = 'subject', styleOpacity, blend, hidden = false } = recipe
  const own = { ...(name !== undefined && { name }), style, font, intensity, color, area, opacity: styleOpacity, blend, hidden }
  return [own, ...(recipe.layers ?? [])].map((layer, index) => {
    const omitted = layer.hidden ? 'hidden' : layer.area === 'background' && !mask ? 'no cutout' : undefined
    return { index, layer, ...(omitted && { omitted }) }
  })
}

/** Checks a recipe from outside and fills in everything it leaves out, except the style. */
export function parseRecipe(input: unknown, registry: Registry): Recipe {
  if (input === undefined) throw new RecipeError('recipe', 'is missing')
  const recipe = object(input, 'recipe', [
    'version',
    'adjust',
    'faceDetail',
    'font',
    'style',
    'intensity',
    'color',
    'ground',
    'backdrop',
    'backdropSoftness',
    'backdropOpacity',
    'backdropColor',
    'backdropGradient',
    'backdropPicture',
    'styleOpacity',
    'blend',
    'post',
    'seed',
    'layers',
    'area',
    'hidden',
    'name',
  ])
  if (recipe.version !== 1) throw new RecipeError('version', 'must be 1')
  const own = style(recipe.style, 'style', registry)
  const painted = colors(recipe.color)
  const ground = recipe.ground === undefined ? painted.background : color(recipe.ground, 'ground')
  return {
    version: 1,
    adjust: params(
      registry.adjustments.flatMap((each) => each.params),
      recipe.adjust,
      'adjust',
    ),
    faceDetail: number(or(recipe.faceDetail, 0.5), 'faceDetail', 0, 1),
    font: font(recipe.font, 'font'),
    style: own,
    intensity: intensity(recipe.intensity),
    color: painted,
    ...(ground !== painted.background && { ground }),
    backdrop: choice(or(recipe.backdrop, 'palette'), 'backdrop', backdrops),
    backdropSoftness: number(or(recipe.backdropSoftness, 1), 'backdropSoftness', 0.25, 4),
    backdropOpacity: number(or(recipe.backdropOpacity, 1), 'backdropOpacity', 0, 1),
    backdropColor: color(or(recipe.backdropColor, '#000000'), 'backdropColor'),
    backdropGradient: gradient(recipe.backdropGradient),
    backdropPicture: picture(recipe.backdropPicture),
    styleOpacity: number(or(recipe.styleOpacity, 1), 'styleOpacity', 0, 1),
    blend: choice(or(recipe.blend, 'normal'), 'blend', blends),
    post: postSteps(recipe.post, registry),
    seed: number(or(recipe.seed, 1), 'seed', 0, 0xffffffff, true),
    ...layered(recipe, registry),
  }
}
