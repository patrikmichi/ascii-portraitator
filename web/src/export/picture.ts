import { stylesIn } from '../effects'
import { groundOf, isGraph, isMerged, nodeById, rgb, type Picturable, type Bitmap, type Photo, type Renderer, type Rgb } from '../engine'
import { encodePng, longestEdge, type PngOptions } from './png'

export type PictureFormat = 'png' | 'jpg' | 'webp'

const types = { jpg: 'image/jpeg', webp: 'image/webp' }
const quality = 0.92

/** Puts a color behind the pixels, which are changed where they are. */
export function flatten(data: Uint8ClampedArray, [r, g, b]: Rgb): void {
  for (let i = 0; i < data.length; i += 4) {
    const alpha = data[i + 3]!
    if (alpha === 255) continue
    const share = alpha / 255
    data[i] = data[i]! * share + r * (1 - share)
    data[i + 1] = data[i + 1]! * share + g * (1 - share)
    data[i + 2] = data[i + 2]! * share + b * (1 - share)
    data[i + 3] = 255
  }
}

/** The color that stands in a file for what is transparent: of a merged picture, its first look's. */
export const fillOf = (renderer: Renderer, recipe: Picturable): string => {
  const [first] = stylesIn(recipe)
  // A picture with no style has no background of its own.
  return first ? groundOf(renderer.parse(first)) : '#000000'
}

/**
 * Whether a file without transparency has anything to fill. A merged picture is opaque wherever
 * its first input is, and where the second covers it whole.
 */
export function seeThrough(picture: Picturable): boolean {
  // What a canvas of nodes leaves transparent is not told before it is drawn.
  if (isGraph(picture)) return true
  if (!isMerged(picture)) return picture.backdrop === 'transparent'
  const through = (id: string): boolean => {
    const node = nodeById(picture, id)
    if (node.type === 'look') return node.backdrop === 'transparent'
    const [first, second] = node.inputs
    return through(first) && (node.mask !== undefined || node.opacity < 1 || through(second))
  }
  return through(picture.nodes.at(-1)!.id)
}

/**
 * The look as a file holds it: without a backdrop when asked, and over its background color
 * otherwise. The sides of a merged picture keep the backdrops they were merged with.
 */
export function backed(recipe: Picturable, transparent: boolean): Picturable {
  if (isMerged(recipe) || isGraph(recipe)) return recipe
  if (transparent) return { ...recipe, backdrop: 'transparent' }
  return recipe.backdrop === 'transparent' ? { ...recipe, backdrop: 'palette' } : recipe
}

/** The pixels of a picture to be written. JPG holds no transparency, so the look's background color fills it. */
export async function renderPicture(
  renderer: Renderer,
  photo: Photo,
  recipe: Picturable,
  { size, format, transparent }: PngOptions & { format: PictureFormat },
): Promise<ImageData> {
  const look = format === 'jpg' ? recipe : backed(recipe, transparent === true)
  const { image } = await renderer.render(photo, look, { size: longestEdge(size, photo) })
  if (format === 'jpg') flatten(image.data, rgb(fillOf(renderer, recipe)))
  return image
}

/** Asked for a type it cannot write, a canvas gives a PNG without a word, so the answer is checked. */
async function convert(canvas: OffscreenCanvas, type: string): Promise<Blob> {
  const blob = await canvas.convertToBlob({ type, quality })
  if (blob.type !== type) throw new Error(`This browser cannot write ${type.slice('image/'.length).toUpperCase()} files.`)
  return blob
}

export async function writesType(type: string): Promise<boolean> {
  const canvas = new OffscreenCanvas(1, 1)
  canvas.getContext('2d')
  return convert(canvas, type).then(
    () => true,
    () => false,
  )
}

export async function encodePicture(image: Bitmap, format: PictureFormat): Promise<Blob> {
  if (format === 'png') return encodePng(image)
  const canvas = new OffscreenCanvas(image.width, image.height)
  const pixels = new ImageData(image.data as Uint8ClampedArray<ArrayBuffer>, image.width, image.height)
  canvas.getContext('2d')!.putImageData(pixels, 0, 0)
  return convert(canvas, types[format])
}
