import { layersOf, shows, type LayerStatus, type Recipe } from '../../engine'
import { isTextStyle, type PictureFormat } from '../../export'
import { stackOf, titles } from '../layers/stack'

export type Format = PictureFormat | 'svg' | 'text' | 'grid'

export const formats: readonly { value: Format; label: string; extension: string }[] = [
  { value: 'png', label: 'PNG', extension: 'png' },
  { value: 'jpg', label: 'JPG', extension: 'jpg' },
  { value: 'webp', label: 'WebP', extension: 'webp' },
  { value: 'svg', label: 'SVG', extension: 'svg' },
  { value: 'text', label: 'Text', extension: 'txt' },
  { value: 'grid', label: 'Style grid', extension: 'png' },
]

export const isPicture = (format: Format): format is PictureFormat =>
  format === 'png' || format === 'jpg' || format === 'webp'

/** Why the drawn layers cannot be written in a format, or undefined when they can. */
export function unavailable(format: Format, recipe: Recipe, photo: { mask?: unknown }): string | undefined {
  if (format !== 'svg' && format !== 'text') return
  const layers = layersOf(recipe, photo)
  const textual = ({ layer: { style } }: LayerStatus) => isTextStyle(style.id, style.params)
  // A text holds one layer, and SVG every layer that is seen.
  const other = format === 'text' ? undefined : layers.filter(shows).find((each) => !textual(each))
  const none = format === 'text' && !layers.some((each) => !each.omitted && textual(each))
  if (!other && !none) return
  if (layers.length > 1) return other ? `${titles(stackOf(recipe))[other.index]} (layer ${other.index + 1}) has no SVG form.` : 'No drawn layer has a text form.'
  if (layers[0]!.layer.style.id === 'typewriter') return 'Letters typed over one another have no text form. Set Strikes to 1.'
  return 'Text and SVG are available for ASCII, block and Braille styles.'
}

/** The photo's name without its extension, so that it can take another. */
export const baseName = (name: string): string => name.replace(/(?<=.)\.[^.]*$/, '')

/** `branch` numbers the files of several branches, which may share a style. */
export function fileName(photo: string, style: string, format: Format, branch?: number): string {
  const { extension } = formats.find((each) => each.value === format)!
  return `${baseName(photo)}-${format === 'grid' ? 'grid' : style}${branch ? `-${branch}` : ''}.${extension}`
}
