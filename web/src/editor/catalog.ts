import { palettes, type Param, type Recipe, type Picturable } from '../engine'
import { parseRecipe, registry, styleGroups, stylesIn } from '../effects'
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

/** The look the editor opens on while photos are cut out. */
export const cutDoc: Doc = lookDoc(looks.find((look) => look.id === 'poster-sticker')!)

/** Another style, with the colors, effects and adjustments kept. */
export const withStyle = (recipe: Recipe, id: string): Recipe => parseRecipe({ ...recipe, style: { id } })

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

export const defaultFaceDetail = parseRecipe({ version: 1, style: { id: 'ascii' } }).faceDetail

/** A long name with its middle left out; the whole one belongs in a `title`. */
export function shortName(name: string, length = 28): string {
  const characters = [...name]
  if (characters.length <= length) return name
  const tail = Math.floor((length - 1) / 2)
  return `${characters.slice(0, length - 1 - tail).join('')}…${characters.slice(-tail).join('')}`
}

export const categories = ['All', 'Text', 'Pixel', 'Print', 'Lines', 'Shapes'] as const

export type Category = (typeof categories)[number]

const groupCategory: Record<string, Category> = {
  characters: 'Text',
  pixels: 'Pixel',
  print: 'Print',
  lines: 'Lines',
  shapes: 'Shapes',
  craft: 'Pixel',
  drawn: 'Shapes',
}

/** Looks listed apart from their style's group, by what they look like. */
const placed: Record<string, Category> = {
  'h-color': 'Pixel',
  'block-duo': 'Pixel',
  'engraved-note': 'Print',
  wood: 'Lines',
  'stipple-gold': 'Shapes',
  pencil: 'Lines',
}

export const categoryOf = ({ id, recipe }: Pick<Look, 'id' | 'recipe'>): Category =>
  placed[id] ?? groupCategory[styleGroups.find((group) => group.styles.includes(recipe.style.id))!.id]!

export interface Swatch {
  id: string
  label: string
  /** The color of the round button. */
  color: string
  background: string
  ink: string
  accent?: string
}

/** Palettes offered beside a look's own colors, each with ink that reads on its ground. */
export const swatches: readonly Swatch[] = [
  { id: 'teal', label: 'Teal', color: '#2EC4B6', background: '#2EC4B6', ink: '#06211E', accent: '#0B4F49' },
  { id: 'pink', label: 'Pink', color: '#FF6F91', background: '#FF6F91', ink: '#1F060E', accent: '#6B1230' },
  { id: 'yellow', label: 'Yellow', color: '#FFD84D', background: '#FFD84D', ink: '#1B1233', accent: '#8A3200' },
  { id: 'violet', label: 'Violet', color: '#23155B', background: '#23155B', ink: '#FFE3D3', accent: '#FF6F91' },
  { id: 'paper', label: 'Paper', color: '#F5F1E8', background: '#F5F1E8', ink: '#1E1B18', accent: '#A8432E' },
]

const sameColors = (a: Recipe['color'], b: Recipe['color']) =>
  a.mode === b.mode && a.background === b.background && a.ink === b.ink && a.accent === b.accent && a.count === b.count

/** The swatch in use: `look` for the look's own colors, empty for colors set by hand. */
export function swatchOf({ color }: Recipe, own: Recipe): string {
  if (sameColors(color, own.color)) return 'look'
  return (
    swatches.find(
      (each) =>
        color.mode === 'palette' &&
        each.background === color.background &&
        each.ink === color.ink &&
        each.accent === color.accent,
    )?.id ?? ''
  )
}

/** The recipe in a swatch's colors, or in the look's own for `look`. */
export function withSwatch(recipe: Recipe, own: Recipe, id: string): Recipe {
  if (id === 'look') return { ...recipe, color: own.color }
  const { background, ink, accent } = swatches.find((each) => each.id === id)!
  return { ...recipe, color: { mode: 'palette', count: recipe.color.count, background, ink, ...(accent && { accent }) } }
}

export type Tag = 'Color' | 'Mono' | 'Duotone'

/** How a look is colored: from the photo, in one ink, or in an ink and an accent. */
export const tagOf = ({ color }: Recipe): Tag => (color.mode !== 'palette' ? 'Color' : color.accent ? 'Duotone' : 'Mono')

export const tabs = ['Explore', 'Favorites', 'Saved'] as const

export type Tab = (typeof tabs)[number]

export interface Listed {
  kind: 'look' | 'preset'
  id: string
  name: string
  recipe: Picturable
  category: Category
  tag: Tag
}

interface Listing {
  tab: Tab
  category: Category
  query: string
  looks: readonly Look[]
  saved: readonly { id: string; name: string; recipe: Picturable }[]
  favorites: readonly string[]
}

/** A saved picture of several styles is listed by its first. */
const firstStyle = (picture: Picturable): Recipe => stylesIn(picture)[0] ?? parseRecipe({ version: 1, style: { id: 'ascii' } })

const listed = (kind: Listed['kind'], { id, name, recipe }: Listing['saved'][number]): Listed => ({
  kind,
  id,
  name,
  recipe,
  category: categoryOf({ id, recipe: firstStyle(recipe) }),
  tag: tagOf(firstStyle(recipe)),
})

/**
 * What a tab of the looks shows, under headings where all categories of the looks are explored.
 * The search reads names, styles, categories and tags.
 */
export function listing({ tab, category, query, looks, saved, favorites }: Listing): { title?: Category; items: Listed[] }[] {
  const words = query.trim().toLowerCase()
  const all =
    tab === 'Saved'
      ? saved.map((preset) => listed('preset', preset))
      : looks.filter((look) => tab === 'Explore' || favorites.includes(look.id)).map((look) => listed('look', look))
  const items = all.filter(
    (item) =>
      (category === 'All' || item.category === category) &&
      [item.name, ...stylesIn(item.recipe).map((look) => styleById(look.style.id).label), item.category, item.tag].some((text) => text.toLowerCase().includes(words)),
  )
  if (tab !== 'Explore' || category !== 'All') return items.length ? [{ items }] : []
  return categories.flatMap((title) => {
    const under = items.filter((item) => item.category === title)
    return under.length ? [{ title, items: under }] : []
  })
}
