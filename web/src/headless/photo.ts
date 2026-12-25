/** The photo of a job: its subject cut out, its faces found and the part to draw chosen. */
import { framing, type Aspect, type Bitmap, type Mask, type Photo, type Rect } from '../engine'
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

/** An option that the job uses and that cannot be met, found before anything is cut out. */
export class Refusal extends Error {}

async function folderModel(id: string): Promise<MaskProvider> {
  const found = (await localApi()).providers.find((provider) => provider.id === id)
  if (!found) throw new Refusal(`There is no model ${JSON.stringify(id.replace('folder:', ''))} in the model folder.`)
  return found
}

/** The screen color that was asked for, as the screen provider takes it. */
function screenColor(key: string, aliases?: Record<string, string>): [number, number, number] {
  let hex: string
  try {
    hex = resolveColor(key, aliases)
  } catch (error) {
    throw new Refusal((error as Error).message)
  }
  return [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16)) as [number, number, number]
}

/**
 * The crop around everything visible at a ratio, which `padding` widens by that share of each
 * side. The bounds are fitted to the ratio themselves, so a long subject stays close to its size.
 */
export function subjectCrop({ data, width, height }: Bitmap, aspect: Aspect, padding = 0.045): Rect {
  let [left, top, right, bottom] = [width, height, 0, 0]
  for (let i = 0; i < width * height; i++) {
    if (data[i * 4 + 3]! < 24) continue
    const x = i % width
    const y = Math.floor(i / width)
    left = Math.min(left, x)
    top = Math.min(top, y)
    right = Math.max(right, x + 1)
    bottom = Math.max(bottom, y + 1)
  }
  if (right <= left || bottom <= top) throw new Error('Foreground mask is empty.')
  const [across, down] = String(aspect).split(':').map(Number)
  const ratio = aspect === 'original' ? width / height : across! / (down ?? 1)
  const inner = Math.max(right - left, (bottom - top) * ratio)
  const w = inner + 2 * Math.round((inner * padding) / (1 - 2 * padding))
  const h = w / ratio
  return { x: (left + right - w) / 2, y: (top + bottom - h) / 2, width: w, height: h }
}

async function modelNamed({ model = 'modnet', falOutput = 'cutout' }: Cutting): Promise<MaskProvider> {
  if (model === 'modnet') return modnetProvider()
  if (model.startsWith('fal:')) return falProvider(model.slice(4), falOutput)
  return folderModel(model)
}

async function cutOut(image: ImageData, job: Cutting): Promise<Mask | undefined> {
  const { matte = 'auto', key, tolerance, model, palettes } = job
  const { signal } = new AbortController()
  if (job.mask) return importedProvider(await fetchBlob(job.mask)).mask(image, signal)
  if (matte === 'keep' || matte === 'alpha' || (matte === 'auto' && hasTransparency(image))) return undefined
  // Naming a model asks for it, so a flat backdrop is only removed by color without one.
  if (matte === 'key' || (matte === 'auto' && model === undefined)) {
    const color = key === undefined ? undefined : screenColor(key, palettes?.aliases)
    const screen = screenProvider({ tolerance, ...(color && { color }) })
    if (matte === 'key') return screen.mask(image, signal)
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
  const keep = matte === 'keep' && !supplied && aspect !== undefined
  return keep ? framing(subject, aspect, true) : subjectCrop(subject, aspect ?? '1:1', padding)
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
  } catch {
    return photo
  }
}
