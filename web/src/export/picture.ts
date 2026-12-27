import { rgb, type Bitmap, type Photo, type Recipe, type Renderer, type Rgb } from '../engine'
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

/** The pixels of a picture to be written. JPG holds no transparency, so the look's background color fills it. */
export async function renderPicture(
  renderer: Renderer,
  photo: Photo,
  recipe: Recipe,
  { size, format, transparent }: PngOptions & { format: PictureFormat },
): Promise<ImageData> {
  const look: Recipe = transparent && format !== 'jpg' ? { ...recipe, backdrop: 'transparent' } : recipe
  const { image } = await renderer.render(photo, look, { size: longestEdge(size, photo) })
  if (format === 'jpg') flatten(image.data, rgb(renderer.parse(recipe).color.background))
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
