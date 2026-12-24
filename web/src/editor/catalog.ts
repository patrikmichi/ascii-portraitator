import { palettes, type Param, type Recipe } from '../engine'
import { parseRecipe, registry } from '../effects'
import { looks, type Look } from '../looks'
import type { Doc } from './history'

export const adjustParams = registry.adjustments.flatMap((effect) => effect.params)

export const styleById = (id: string) => registry.styles.find((each) => each.id === id)!

/** Whether an effect draws from the cutout alone, so that without one it changes nothing. */
export const needsMask = (id: string): boolean =>
  registry.post.some((effect) => effect.id === id && effect.scoped === false && effect.spills !== undefined)

/** Whether part of what a recipe draws shows only when the photo is cut out. */
const needsCutout = ({ backdrop, post }: Recipe): boolean =>
  backdrop === 'blurred' || post.some((step) => step.scope !== 'all' || needsMask(step.id))

const uncut = looks.filter((look) => !needsCutout(look.recipe))

/** The looks that look as their names say on this photo. */
export const looksFor = (cutout: boolean): readonly Look[] => (cutout ? looks : uncut)

export const lookDoc = (look: Look): Doc => ({ recipe: look.recipe, source: { kind: 'look', id: look.id } })

export const initialDoc: Doc = lookDoc(looks[0]!)

/** Another style, with the colors, effects and adjustments kept. */
export const withStyle = (recipe: Recipe, id: string): Recipe => parseRecipe({ ...recipe, style: { id } })

/** What a style's thumbnail shows: the style as it comes, in the colors in use. */
export const styleSample = ({ color, font }: Recipe, id: string): Recipe =>
  parseRecipe({ version: 1, style: { id }, color, font })

export const paletteList = Object.entries(palettes).map(([id, palette]) => ({
  id,
  label: palette.label,
  background: palette.background,
  ink: palette.ink,
  accent: 'accent' in palette ? palette.accent : undefined,
}))

export const paletteOf = ({ color }: Recipe) =>
  paletteList.find(
    (each) => each.background === color.background && each.ink === color.ink && each.accent === color.accent,
  )

/** The step a slider and the arrow keys move a number by. */
export function stepOf(param: Param & { type: 'number' }): number {
  if (param.step !== undefined) return param.step
  if (param.integer) return 1
  return 10 ** Math.floor(Math.log10((param.max - param.min) / 100))
}

export const formatNumber = (value: number, step: number): string =>
  String(Number(value.toFixed(Math.max(0, -Math.floor(Math.log10(step))))))

export function colorSummary(recipe: Recipe): string {
  if (recipe.color.mode === 'photo') return 'Photo colors'
  if (recipe.color.mode === 'photo-palette') return `${recipe.color.count} detected colors`
  return paletteOf(recipe)?.label ?? 'Custom'
}

export function effectsSummary({ post }: Recipe): string {
  if (!post.length) return 'Off'
  if (post.length > 1) return `${post.length} on`
  return registry.post.find((effect) => effect.id === post[0]!.id)!.label
}

export const defaultFaceDetail = parseRecipe({ version: 1, style: { id: 'ascii' } }).faceDetail

export function adjustSummary({ adjust, faceDetail }: Recipe): string {
  const changed =
    faceDetail !== defaultFaceDetail ||
    adjustParams.some((param) => param.id !== 'auto' && adjust[param.id] !== param.default)
  if (changed) return 'Adjusted'
  return adjust.auto ? 'Auto' : 'Off'
}

/** A long name with its middle left out; the whole one belongs in a `title`. */
export function shortName(name: string, length = 28): string {
  const characters = [...name]
  if (characters.length <= length) return name
  const tail = Math.floor((length - 1) / 2)
  return `${characters.slice(0, length - 1 - tail).join('')}…${characters.slice(-tail).join('')}`
}
