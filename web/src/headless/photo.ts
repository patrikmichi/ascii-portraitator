/** The photo of a job: its subject cut out, its faces found and the part to draw chosen. */
import { framing, type Aspect, type Mask, type Photo } from '../engine'
import {
  falProvider,
  hasTransparency,
  importedProvider,
  localApi,
  modnetProvider,
  screenProvider,
  type MaskProvider,
} from '../masking'
import { decodeImage } from '../masking/decode'
import { detectFaces } from '../portrait'
import { resolveColor, type PaletteFile } from './recipe'

export interface Cutting {
  /** URL of a mask that replaces every other way of cutting out. */
  mask?: string
  matte?: 'auto' | 'alpha' | 'key' | 'person' | 'keep'
  /** The screen color to remove. */
  key?: string
  tolerance?: number
  padding?: number
  aspect?: Aspect
  /** A model the user asked for: `modnet`, `folder:<id>` or `fal:<endpoint>`. */
  model?: string
  falOutput?: 'cutout' | 'mask'
  palettes?: PaletteFile
}

export async function fetchBlob(url: string): Promise<Blob> {
  const response = await fetch(url)
  if (!response.ok) throw new Error(`cannot read an input: status ${response.status}`)
  return response.blob()
}

async function modelNamed({ model = 'modnet', falOutput = 'cutout' }: Cutting): Promise<MaskProvider> {
  if (model === 'modnet') return modnetProvider()
  if (model.startsWith('fal:')) return falProvider(model.slice(4), falOutput)
  const found = (await localApi()).providers.find((provider) => provider.id === model)
  if (!found) throw new Error(`There is no model ${JSON.stringify(model.replace('folder:', ''))} in the model folder.`)
  return found
}

async function cutOut(image: ImageData, job: Cutting): Promise<Mask | undefined> {
  const { matte = 'auto', key, tolerance, model, palettes } = job
  const { signal } = new AbortController()
  if (job.mask) return importedProvider(await fetchBlob(job.mask)).mask(image, signal)
  if (matte === 'keep' || matte === 'alpha' || (matte === 'auto' && hasTransparency(image))) return undefined
  const color = key === undefined ? undefined : resolveColor(key, palettes?.aliases)
  const screen = screenProvider({
    tolerance,
    ...(color && { color: [1, 3, 5].map((i) => Number.parseInt(color.slice(i, i + 2), 16)) as [number, number, number] }),
  })
  if (matte === 'key') return screen.mask(image, signal)
  // Naming a model asks for it, so a flat backdrop is only removed by color without one.
  if (matte === 'auto' && model === undefined) {
    try {
      return await screen.mask(image, signal)
    } catch {
      // Not a flat backdrop.
    }
  }
  return (await modelNamed(job)).mask(image, signal)
}

/** The crop of the photo that the subject fills, at the asked ratio. */
function crop(image: ImageData, mask: Mask | undefined, { matte, aspect, padding, mask: supplied }: Cutting) {
  let subject = image
  if (mask) {
    const data = new Uint8ClampedArray(image.data)
    for (let i = 0; i < mask.data.length; i++) data[i * 4 + 3] = (data[i * 4 + 3]! * mask.data[i]!) / 255
    subject = new ImageData(data, image.width, image.height)
  }
  return framing(subject, aspect ?? '1:1', matte === 'keep' && !supplied && aspect !== undefined, padding)
}

export async function preparePhoto(url: string, job: Cutting): Promise<Photo> {
  const image = await decodeImage(await fetchBlob(url))
  const mask = await cutOut(image, job)
  return { image, mask, crop: crop(image, mask, job) }
}

/** Faces only refine the portrait, so a photo is drawn without them when they cannot be looked for. */
export async function withFaces(photo: Photo): Promise<Photo> {
  try {
    const faces = await detectFaces(photo.image as ImageData, new AbortController().signal)
    return { ...photo, faces }
  } catch (error) {
    console.warn('faces were not looked for', error)
    return photo
  }
}
