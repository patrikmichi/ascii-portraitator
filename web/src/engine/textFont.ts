/**
 * The fonts that texts are set in. Their glyphs are read as outlines, so that a text has the
 * same shape on the screen, in every export size and in SVG. Licenses are beside the files.
 */
import type { Font } from 'opentype.js'
import { fonts } from './font'

export type TextWeight = 400 | 700

export interface TextFontFace {
  id: string
  label: string
  /** The file of each weight the font comes in. */
  files: Partial<Record<TextWeight, string>>
}

const file = (name: string) => `fonts/${name}`
const mono = (id: (typeof fonts)[number]['id'], weight: TextWeight) => {
  const { label, file } = fonts.find((each) => each.id === id)!
  return { id, label, files: { [weight]: file } as TextFontFace['files'] }
}

export const textFonts = [
  { id: 'inter', label: 'Inter', files: { 400: file('Inter-Regular.ttf'), 700: file('Inter-Bold.ttf') } },
  { id: 'lora', label: 'Lora', files: { 400: file('Lora-Regular.ttf'), 700: file('Lora-Bold.ttf') } },
  { id: 'caveat', label: 'Caveat (handwriting)', files: { 400: file('Caveat-Regular.ttf'), 700: file('Caveat-Bold.ttf') } },
  { id: 'bebas', label: 'Bebas Neue (capitals)', files: { 400: file('BebasNeue-Regular.ttf') } },
  mono('dejavu', 700),
  mono('jetbrains', 700),
  mono('plex', 700),
  mono('departure', 400),
] as const satisfies readonly TextFontFace[]

export type TextFontId = (typeof textFonts)[number]['id']

export const textFontById = (id: TextFontId): TextFontFace => textFonts.find((each) => each.id === id)!

export async function parseTextFont(bytes: ArrayBuffer): Promise<Font> {
  // Loaded with the first text, so that a recipe without one does not wait for it.
  const { parse } = await import('opentype.js')
  return parse(bytes)
}

async function load(path: string): Promise<Font> {
  const response = await fetch(import.meta.env.BASE_URL + path)
  if (!response.ok) throw new Error(`The font could not be loaded: ${response.status}`)
  return parseTextFont(await response.arrayBuffer())
}

const loading = new Map<string, Promise<Font>>()

export function loadTextFont(id: TextFontId, weight: TextWeight): Promise<Font> {
  const path = textFontById(id).files[weight]
  if (!path) throw new Error(`The ${id} font has no weight ${weight}.`)
  let loaded = loading.get(path)
  if (!loaded) {
    loaded = load(path).catch((error: unknown) => {
      loading.delete(path)
      throw error
    })
    loading.set(path, loaded)
  }
  return loaded
}
