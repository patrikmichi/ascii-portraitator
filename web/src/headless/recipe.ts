/** The recipe of a job: a look or a recipe, with what the job sets on top of it. */
import { parsePicture, parseRecipe, registry, styleAliases } from '../effects'
import { looksIn, normalizeColor, palettes, type AnyRecipe, type ColorMode, type Param, type Recipe } from '../engine'
import { looks } from '../looks'

export interface Setting {
  effect: string
  param: string
  value: string
}

interface Preset {
  background: string
  ink: string
  accent?: string
}

/** A palette file of the user, which stands in for the built-in palettes. */
export interface PaletteFile {
  default: string
  presets: Record<string, Preset>
  aliases?: Record<string, string>
}

export interface Choices {
  /** A look's id or a recipe. */
  recipe?: unknown
  style?: string
  preset?: string
  background?: string
  ink?: string
  accent?: string
  colorMode?: ColorMode
  paletteSize?: number
  columns?: number
  sets?: Setting[]
  palettes?: PaletteFile
  /** URL of the user's own background picture. */
  picture?: string
}

type Fields = Record<string, unknown>
interface Draft extends Fields {
  adjust?: Fields
  style?: { id?: string; params?: Fields }
  color?: Fields
  post?: { id: string; scope?: string; params?: Fields }[]
}

export const styleIds = (): string[] => registry.styles.map((style) => style.id)

function checkStyle(id: string): void {
  if (!styleIds().includes(id) && !styleAliases[id]) {
    throw new Error(`Unknown style ${JSON.stringify(id)}. Choose from ${styleIds().join(', ')}.`)
  }
}

export function findLook(id: string) {
  const look = looks.find((each) => each.id === id)
  if (!look) throw new Error(`Unknown look ${JSON.stringify(id)}. Choose from ${looks.map((each) => each.id).join(', ')}.`)
  return look
}

/** `#RRGGBB` for a hex color, a palette color name or an opaque CSS color. */
export function resolveColor(value: string, aliases: Record<string, string> = {}): string {
  const named = aliases[value.trim().toLowerCase()] ?? value
  const known = normalizeColor(named)
  if (known) return known
  const context = new OffscreenCanvas(1, 1).getContext('2d')!
  // A value the canvas cannot read leaves the style as it was, whatever that was.
  const read = (before: string) => {
    context.fillStyle = before
    context.fillStyle = named
    return String(context.fillStyle)
  }
  const first = read('#000000')
  if (first !== read('#ffffff') || !first.startsWith('#')) {
    throw new Error(`${JSON.stringify(value)} must be an opaque hex color or color name.`)
  }
  return normalizeColor(first)!
}

function presetOf(name: string | undefined, file: PaletteFile | undefined): Preset {
  const all: Record<string, Preset> = file ? file.presets : palettes
  const wanted = name ?? file?.default ?? 'white-on-purple'
  const preset = all?.[wanted]
  if (typeof preset?.background !== 'string' || typeof preset.ink !== 'string') {
    throw new Error(`Unknown preset ${JSON.stringify(wanted)}. Choose from ${Object.keys(all ?? {}).join(', ')}.`)
  }
  return preset
}

/** The color part of the recipe. Without a look or recipe to start from, a preset fills it. */
function colors(choices: Choices, base: Fields | undefined, started: boolean): Fields {
  const { preset, background, ink, accent, colorMode, paletteSize, palettes: file } = choices
  const color = (value: string | undefined) => (value === undefined ? undefined : resolveColor(value, file?.aliases))
  const own = background !== undefined || ink !== undefined
  const result: Fields = { ...base }
  if (!started || preset !== undefined || file) {
    const from = presetOf(preset, file)
    result.background = color(background ?? from.background)
    result.ink = color(ink ?? from.ink)
    // A preset's accent belongs to its own background and ink.
    result.accent = color(accent ?? (own ? undefined : from.accent))
  } else {
    if (own) delete result.accent
    if (background !== undefined) result.background = color(background)
    if (ink !== undefined) result.ink = color(ink)
    if (accent !== undefined) result.accent = color(accent)
  }
  if (result.accent === undefined) delete result.accent
  if (colorMode !== undefined) result.mode = colorMode
  if (paletteSize !== undefined) result.count = paletteSize
  return result
}

/** The text of a setting as its parameter's type. What does not fit stays text, for the checks to refuse. */
function typed(params: readonly Param[], { param, value }: Setting): unknown {
  const type = params.find((each) => each.id === param)?.type
  if (type === 'number' && value.trim() !== '' && !Number.isNaN(Number(value))) return Number(value)
  if (type === 'boolean' && (value === 'true' || value === 'false')) return value === 'true'
  if (type === 'curve') {
    try {
      return JSON.parse(value)
    } catch {
      return value
    }
  }
  if (type === 'point') {
    const [x, y, ...more] = value.replace(/^\s*\[|\]\s*$/g, '').split(',')
    const at = [x, y].map((each) => (each?.trim() ? Number(each) : NaN))
    if (!more.length && at.every((each) => !Number.isNaN(each))) return at
  }
  return value
}

/** A recipe's style with an alias written out, as the style it stands for and its params. */
function writtenOut(style: Draft['style']): Draft['style'] {
  const alias = styleAliases[style?.id ?? '']
  return alias ? { id: alias.id, params: { ...alias.params, ...style!.params } } : style
}

/** `name` is what the style was asked for as, which settings may use as well as its id. */
function apply(draft: Draft, setting: Setting, name: string | undefined): void {
  const { effect, param, value } = setting
  const adjustment = registry.adjustments.find((each) => each.id === effect)
  const style = draft.style!
  const post = registry.post.find((each) => each.id === effect)
  if (adjustment) {
    draft.adjust = { ...draft.adjust, [param]: typed(adjustment.params, setting) }
  } else if (effect === style.id || effect === name) {
    const id = styleAliases[effect]?.id ?? effect
    const definition = registry.styles.find((each) => each.id === id)!
    style.params = { ...style.params, [param]: typed(definition.params, setting) }
  } else if (post) {
    const steps = draft.post ?? []
    const step = steps.find((each) => each.id === effect) ?? { id: effect }
    const changed =
      param === 'scope'
        ? { ...step, scope: value }
        : { ...step, params: { ...step.params, [param]: typed(post.params, setting) } }
    draft.post = [...steps.filter((each) => each.id !== effect), changed]
  } else {
    const usable = [...registry.adjustments.map((each) => each.id), style.id, ...registry.post.map((each) => each.id)]
    throw new Error(`Unknown effect ${JSON.stringify(effect)}. Settings apply to ${usable.join(', ')}.`)
  }
}

/** What a job may set on top of a recipe, none of which says which side of a merge it means. */
const overrides = ['preset', 'background', 'ink', 'accent', 'colorMode', 'paletteSize', 'columns', 'sets', 'palettes'] as const

const mergedGiven = (given: unknown) => (given as { version?: unknown } | null | undefined)?.version === 2

/** The recipe a job starts from: a look's, or the one that was given. */
const givenOf = ({ recipe }: Choices): unknown => (typeof recipe === 'string' ? findLook(recipe).recipe : recipe)

/** A job's recipe, which is a merged picture as it is or one look with what the job sets. */
export function buildPicture(choices: Choices, style: string | undefined, size: number): AnyRecipe {
  const given = givenOf(choices)
  if (!mergedGiven(given)) return buildRecipe(choices, style, size)
  if (style !== undefined || overrides.some((key) => choices[key] !== undefined && !(Array.isArray(choices[key]) && !choices[key].length))) {
    throw new Error('A merged recipe is drawn as it is: change its sides in the recipe instead of with options.')
  }
  const picture = parsePicture(given)
  if (choices.picture !== undefined && !looksIn(picture).some((look) => look.backdrop === 'picture')) {
    throw new Error('No side of the merged recipe has a picture backdrop, so the background picture would not show: set "backdrop": "picture" on the side it belongs behind.')
  }
  return picture
}

/**
 * The recipe a job draws with the given style, checked and complete. Without a style the look's
 * or recipe's own is used, and without either the style is dither. `size` limits the default
 * number of columns, so that a cell is never narrower than a pixel.
 */
export function buildRecipe(choices: Choices, style: string | undefined, size: number): Recipe {
  const given = givenOf(choices)
  const started = given !== undefined
  if (started && (typeof given !== 'object' || given === null || Array.isArray(given))) {
    throw new Error('A recipe is a JSON object or the id of a look.')
  }
  // Merging would hide a value of the wrong shape, so what was given is checked on its own first.
  if (started) parseRecipe({ ...(given as Draft), style: (given as Draft).style === undefined ? { id: 'dither' } : (given as Draft).style })
  const base = (given ?? { version: 1 }) as Draft
  const id = style ?? base.style?.id ?? 'dither'
  checkStyle(id)

  const own = writtenOut(base.style)
  const draft: Draft = {
    ...base,
    style: id === base.style?.id || id === own?.id ? { ...own } : { id },
    color: colors(choices, base.color, started),
  }
  // The photo's own colors are wanted as they are, which automatic exposure would change.
  if (!started && choices.colorMode !== undefined && choices.colorMode !== 'palette') draft.adjust = { auto: false }
  if (choices.picture !== undefined) draft.backdrop = 'picture'
  // A background set on the job is meant to be what is seen, also where the recipe keeps a ground.
  if (choices.background !== undefined || choices.preset !== undefined || choices.palettes) delete draft.ground
  if (choices.columns !== undefined) draft.style!.params = { ...draft.style!.params, columns: choices.columns }
  for (const setting of choices.sets ?? []) apply(draft, setting, id)

  const recipe = parseRecipe(draft)
  const columns = recipe.style.params.columns as number
  if (choices.columns !== undefined || columns <= size) return recipe
  return parseRecipe({ ...recipe, style: { id: recipe.style.id, params: { ...recipe.style.params, columns: size } } })
}
