import type { Recipe } from '../../engine'
import { isTextStyle, type PictureFormat } from '../../export'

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

/** Why the style cannot be written in a format, or undefined when it can. */
export function unavailable(format: Format, { id, params }: Recipe['style']): string | undefined {
  if ((format !== 'svg' && format !== 'text') || isTextStyle(id, params)) return
  if (id === 'typewriter') return 'Letters typed over one another have no text form. Set Strikes to 1.'
  return 'Text and SVG are available for ASCII, block and Braille styles.'
}

/** The photo's name without its extension, so that it can take another. */
export const baseName = (name: string): string => name.replace(/(?<=.)\.[^.]*$/, '')

export function fileName(photo: string, style: string, format: Format): string {
  const { extension } = formats.find((each) => each.value === format)!
  return `${baseName(photo)}-${format === 'grid' ? 'grid' : style}.${extension}`
}
