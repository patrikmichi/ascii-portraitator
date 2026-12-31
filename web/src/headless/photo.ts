/** The photo of a job: its subject cut out, its faces found and the part to draw chosen. */
import { cutout, framing, subjectCrop, turnedPhoto, type Aspect, type Bitmap, type Mask, type Photo, type Turn } from '../engine'
import { decodePicture } from '../editor/background/picture'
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

export { subjectCrop }

export interface Cutting {
  /** URL of a mask that replaces every other way of cutting out. */
  mask?: string
  matte?: 'auto' | 'alpha' | 'key' | 'person' | 'keep'
  /** The screen color to remove. */
  key?: string
  tolerance?: number
  padding?: number
  aspect?: Aspect
  turn?: Turn
  /** URL of the user's own background picture. */
  picture?: string
  /** URLs of the pictures that the image nodes of a graph name. */
  images?: Readonly<Record<string, string>>
  /** A model the user asked for: `modnet`, `folder:<id>` or `fal:<endpoint>`. */
  model?: string
  falOutput?: 'cutout' | 'mask'
  palettes?: PaletteFile
}

/**
 * A request to the program that drives the page. The browser says no more than that one failed,
 * also when it arrived and the answer was lost, so the error says which it was and no more. None
 * is sent again: each input can be read only once, and each result written once.
 */
export async function request(what: string, url: string, init?: RequestInit): Promise<Response> {
  try {
    return await fetch(url, init)
  } catch (error) {
    const { port } = new URL(url)
    throw new Error(`the request to ${what} on port ${port} of this program failed (${(error as Error).message})`)
  }
}

export async function fetchBlob(what: string, url: string): Promise<Blob> {
  const response = await request(`read the ${what}`, url)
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

async function modelNamed({ model = 'modnet', falOutput = 'cutout' }: Cutting): Promise<MaskProvider> {
  if (model === 'modnet') return modnetProvider()
  if (model.startsWith('fal:')) return falProvider(model.slice(4), falOutput)
  return folderModel(model)
}

async function cutOut(image: ImageData, job: Cutting): Promise<Mask | undefined> {
  const { matte = 'auto', key, tolerance, model, palettes } = job
  const { signal } = new AbortController()
  if (job.mask) return importedProvider(await fetchBlob('mask', job.mask)).mask(image, signal)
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

/** The crop of the photo that the subject, cut out of it, fills at the asked ratio. */
function crop(subject: Bitmap, { matte, aspect, padding, mask: supplied }: Cutting) {
  const keep = matte === 'keep' && !supplied && aspect !== undefined
  return keep ? framing(subject, aspect, true) : subjectCrop(subject, aspect ?? '1:1', padding)
}

async function background(url: string): Promise<ImageData> {
  const file = await fetchBlob('picture', url)
  try {
    return await decodePicture(file)
  } catch (error) {
    throw new Refusal(`The background picture cannot be used: ${(error as Error).message}`)
  }
}

async function named(name: string, url: string): Promise<[string, ImageData]> {
  const file = await fetchBlob(`picture ${name}`, url)
  try {
    return [name, await decodePicture(file)]
  } catch (error) {
    throw new Refusal(`The picture ${JSON.stringify(name)} cannot be used: ${(error as Error).message}`)
  }
}

export const readPhoto = async (url: string): Promise<ImageData> => decodeImage(await fetchBlob('photo', url))

/** `read` is the photo where it had to be read before this: each input can be read only once. */
export async function preparePhoto(url: string, job: Cutting, read?: ImageData): Promise<Photo> {
  const image = read ?? (await readPhoto(url))
  // Read before the cutout: a picture that cannot be used is refused before anything is paid for.
  const picture = job.picture ? await background(job.picture) : undefined
  const images = job.images && Object.fromEntries(await Promise.all(Object.entries(job.images).map(([name, url]) => named(name, url))))
  const mask = await cutOut(image, job)
  if (picture && !mask && !hasTransparency(image)) {
    throw new Refusal('A background picture needs a subject that is cut out from the photo.')
  }
  // The crop is in the turned picture; all else stays in the photo's own pixels.
  const upright = turnedPhoto({ image, mask, turn: job.turn })
  return {
    image,
    mask,
    turn: job.turn,
    crop: crop(cutout(upright), job),
    ...(picture && { picture }),
    ...(images && { pictures: images }),
  }
}

/** Faces only refine the portrait, so a photo is drawn without them when they cannot be looked for. */
export async function withFaces(photo: Photo): Promise<Photo> {
  try {
    const faces = await detectFaces(photo.image as ImageData, new AbortController().signal, photo.turn)
    return { ...photo, faces }
  } catch {
    return photo
  }
}
