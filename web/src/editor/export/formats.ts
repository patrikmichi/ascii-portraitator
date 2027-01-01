import { photoLooks } from '../../effects'
import { isGraph, isMerged, layersOf, looksIn, shows, type Graph, type Picturable, type LayerStatus, type Recipe } from '../../engine'
import { isTextStyle, type PictureFormat } from '../../export'
import type { Format as AnimationFormat } from '../../motion/encode'
import { stackOf, titles } from '../layers/stack'

export type Format = PictureFormat | 'svg' | 'text' | 'grid' | AnimationFormat

export const formats: readonly { value: Format; label: string; extension: string }[] = [
  { value: 'png', label: 'PNG', extension: 'png' },
  { value: 'jpg', label: 'JPG', extension: 'jpg' },
  { value: 'webp', label: 'WebP', extension: 'webp' },
  { value: 'svg', label: 'SVG', extension: 'svg' },
  { value: 'text', label: 'Text', extension: 'txt' },
  { value: 'grid', label: 'Style grid', extension: 'png' },
]

/** What a picture that moves can also be written as, and the sizes and frame rates of each, the usual first. */
export const animations: readonly { value: AnimationFormat; label: string; extension: string; edges: readonly number[]; rates: readonly number[] }[] = [
  { value: 'mp4', label: 'MP4', extension: 'mp4', edges: [1280, 1920], rates: [24, 12, 30] },
  { value: 'webm', label: 'WebM', extension: 'webm', edges: [1280, 1920], rates: [24, 12, 30] },
  // A GIF times its frames in hundredths of a second, and grows fast with its size.
  { value: 'gif', label: 'GIF', extension: 'gif', edges: [480, 640], rates: [20, 10] },
]

export const animationOf = (format: Format) => animations.find((each) => each.value === format)

export const isPicture = (format: Format): format is PictureFormat =>
  format === 'png' || format === 'jpg' || format === 'webp'

/** Why a picture cannot be written in a format, or undefined when it can. */
export function unavailable(format: Format, recipe: Picturable, photo: { mask?: unknown }): string | undefined {
  if (isGraph(recipe)) {
    if (format === 'grid') return 'The style grid shows one look, not a canvas of nodes.'
    if (format !== 'svg' && format !== 'text') return
    return writtenLook(format, recipe, photo) ? undefined : `No style drawn from the photo on this canvas has ${format === 'svg' ? 'an SVG' : 'a text'} form.`
  }
  if (isMerged(recipe)) {
    if (format === 'grid') return 'The style grid shows one look, not a merged picture.'
    // SVG and text take what of a merged picture they can, and need one side that they can.
    const reasons = looksIn(recipe).map((look) => lookUnavailable(format, look, photo))
    return reasons.includes(undefined) ? undefined : `No side of this merged picture has ${format === 'svg' ? 'an SVG' : 'a text'} form.`
  }
  return lookUnavailable(format, recipe, photo)
}

/** What SVG or text of a canvas holds: the last style drawn from the photo that has that form. */
export const writtenLook = (format: 'svg' | 'text', graph: Graph, photo: { mask?: unknown }): Recipe | undefined =>
  photoLooks(graph).findLast((look) => lookUnavailable(format, look, photo) === undefined)

function lookUnavailable(format: Format, recipe: Recipe, photo: { mask?: unknown }): string | undefined {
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
  const { extension } = animationOf(format) ?? formats.find((each) => each.value === format)!
  return `${baseName(photo)}-${format === 'grid' ? 'grid' : style}${branch ? `-${branch}` : ''}.${extension}`
}
