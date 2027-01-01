/** Project files: a photo with its cutout, crop and look, to go on with later. */
import { parseRecipe } from '../../effects'
import { framing, maxSize, mostNodes, orientation, type Bitmap, type PostStep, type Recipe, type Rect, type Turn } from '../../engine'
import { encodePicture, encodePng } from '../../export'
import type { Mask } from '../../masking/types'
import type { Canvas } from '../canvas/types'
import type { Marks } from '../document/branches'
import { readCanvas, readMarks } from '../document/saved'
import type { Positions } from '../document/branches'
import { readBranches, readPositions, type SavedBranches } from '../document/old'
import { aspects, bounded, masked, type Frame, type FrameAspect } from '../frame/crop'
import { decodePicture, unopened, type Picture } from '../background/picture'
import { changing, turnedSize } from '../frame/turn'

export const projectExtension = '.portraitator'

const format = 'ascii-portraitator'
const maxBytes = 64 * 1024 * 1024

export interface Project {
  name: string
  mask: Mask | undefined
  /** Whether the person is cut out, which a mask that is still being made does not show. */
  cutout: boolean
  frame: Frame | undefined
  /** How the photo is set upright, which the crop is in. Absent while it is not turned. */
  turn?: Turn | undefined
  /** The user's own background picture. */
  picture?: Bitmap | undefined
  /** The pictures that image nodes name, by those names; as its file one that cannot be opened. */
  pictures?: Readonly<Record<string, Bitmap | Picture>> | undefined
  /** The chosen style's, where there are several. */
  recipe: Recipe
  /** The looks tried side by side, which projects held before they held a canvas. */
  branches?: SavedBranches | undefined
  /** Where the cards of one recipe's nodes were put. */
  positions?: Positions | undefined
  /** The effects of one recipe that are switched off. */
  bypassed?: readonly PostStep[] | undefined
  /** The nodes, where the recipe does not say all of them, and what is known of them. */
  canvas?: Canvas | undefined
  marks?: Marks | undefined
}

/** Why a file is no project that can be opened, in words for whoever chose it. */
export class ProjectError extends Error {}

const invalid = () => new ProjectError('This project file is damaged or was not made by ASCII Portraitator.')
const tooLarge = () => new ProjectError('A project file holds at most 64 MB.')

type Fields = Record<string, unknown>

async function dataUrl(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer())
  let binary = ''
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return `data:${blob.type};base64,${btoa(binary)}`
}

const grey = ({ width, height, data }: Mask): Bitmap => {
  const pixels = new Uint8ClampedArray(data.length * 4).fill(255)
  for (let i = 0; i < data.length; i++) pixels.fill(data[i]!, i * 4, i * 4 + 3)
  return { width, height, data: pixels }
}

export async function writeProject(image: Bitmap, project: Project): Promise<Blob> {
  const { name, mask, cutout, frame, turn, picture, pictures, recipe, positions, bypassed, canvas, marks } = project
  // A version from before the canvas refuses what it would otherwise open as one recipe of it.
  const version = canvas ? 5 : 2
  const nodes = canvas
    ? { canvas, marks }
    : { ...(bypassed?.length && { bypassed }), ...(positions && Object.keys(positions).length && { positions }) }
  const file = async (encode: (pixels: Bitmap) => Promise<Blob>) =>
    new Blob(
      [
        JSON.stringify({
          format,
          version,
          name,
          photo: await dataUrl(await encode(image)),
          mask: mask ? await dataUrl(await encodePng(grey(mask))) : null,
          cutout,
          frame: frame ?? null,
          turn: turn ?? null,
          picture: picture ? await dataUrl(await encode(picture)) : null,
          recipe,
          ...nodes,
          ...(pictures &&
            Object.keys(pictures).length > 0 && {
              pictures: Object.fromEntries(
                await Promise.all(Object.entries(pictures).map(async ([each, held]) => [each, await dataUrl('file' in held ? held.file : await encode(held))])),
              ),
            }),
        }),
      ],
      { type: 'application/json' },
    )
  const exact = await file(encodePng)
  if (exact.size <= maxBytes) return exact
  // A very large photo or picture takes less room as JPG, which only an opaque one can be.
  const opaque = ({ data }: Bitmap) => data.every((value, i) => i % 4 !== 3 || value === 255)
  const smaller = await file((pixels) => (opaque(pixels) ? encodePicture(pixels, 'jpg') : encodePng(pixels)))
  if (smaller.size > maxBytes) throw tooLarge()
  return smaller
}

async function blobOf(url: unknown, types: readonly string[]): Promise<Blob> {
  if (typeof url !== 'string' || !types.some((type) => url.startsWith(`data:${type};base64,`))) throw invalid()
  return (await fetch(url)).blob()
}

export type Decode = (blob: Blob) => Promise<Bitmap>

export const decodePixels: Decode = async (blob) => {
  const bitmap = await createImageBitmap(blob, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' })
  const context = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d', { willReadFrequently: true })!
  context.drawImage(bitmap, 0, 0)
  bitmap.close()
  return context.getImageData(0, 0, context.canvas.width, context.canvas.height)
}

/** The size a WebP states in the header of its first chunk, which each of its three kinds writes its own way. */
function webpSize(bytes: DataView): { width: number; height: number } | undefined {
  const kind = String.fromCharCode(bytes.getUint8(12), bytes.getUint8(13), bytes.getUint8(14), bytes.getUint8(15))
  const short = (at: number) => bytes.getUint16(at, true)
  const long = (at: number) => short(at) + (bytes.getUint8(at + 2) << 16)
  if (kind === 'VP8X') return { width: 1 + long(24), height: 1 + long(27) }
  if (kind === 'VP8 ') return { width: short(26) & 0x3fff, height: short(28) & 0x3fff }
  if (kind === 'VP8L') {
    const bits = bytes.getUint32(21, true)
    return { width: 1 + (bits & 0x3fff), height: 1 + ((bits >>> 14) & 0x3fff) }
  }
}

/** A PNG's, JPEG's or WebP's size as its header states it, read before any pixel is decoded. */
export async function pictureSize(blob: Blob): Promise<{ width: number; height: number } | undefined> {
  const bytes = new DataView(await blob.arrayBuffer())
  const { byteLength } = bytes
  // "RIFF" and "WEBP"
  if (byteLength >= 30 && bytes.getUint32(0) === 0x52494646 && bytes.getUint32(8) === 0x57454250) return webpSize(bytes)
  if (byteLength >= 24 && bytes.getUint32(0) === 0x89504e47 && bytes.getUint32(12) === 0x49484452) {
    return { width: bytes.getUint32(16), height: bytes.getUint32(20) }
  }
  if (byteLength < 4 || bytes.getUint16(0) !== 0xffd8) return
  // The segments of a JPEG, up to the frame header, which holds the size.
  for (let at = 2; at + 9 <= byteLength && bytes.getUint8(at) === 0xff; ) {
    const marker = bytes.getUint8(at + 1)
    if (marker === 0xff) at += 1
    else if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      return { width: bytes.getUint16(at + 7), height: bytes.getUint16(at + 5) }
    } else at += 2 + bytes.getUint16(at + 2)
  }
}

/** Refuses a picture that would take more pixels than the editor holds. */
async function withinLimit(blob: Blob): Promise<Blob> {
  const size = await pictureSize(blob)
  if (!size || Math.max(size.width, size.height) > maxSize) throw invalid()
  return blob
}

/** The mask of a picture, taken from one of its channels, of the photo's size. */
function maskOf(picture: Bitmap, photo: Bitmap, channel: 0 | 3): Mask {
  const { width, height, data } = picture
  if (width !== photo.width || height !== photo.height) throw invalid()
  return { width, height, data: Uint8Array.from({ length: width * height }, (_, i) => data[i * 4 + channel]!) }
}

export function checkedFrame(value: unknown): Frame | undefined {
  if (value === null || value === undefined) return
  const { aspect, crop } = value as Fields
  const { x, y, width, height } = (crop ?? {}) as Fields
  const sides = [x, y, width, height]
  if (
    !aspects.some((each) => each.value === aspect) ||
    !sides.every((side) => typeof side === 'number' && Number.isFinite(side)) ||
    (width as number) < 1 ||
    (height as number) < 1
  ) {
    throw invalid()
  }
  return { aspect: aspect as FrameAspect, crop: { x, y, width, height } as Rect }
}

export function checkedTurn(value: unknown): Turn | undefined {
  if (value === null || value === undefined) return
  const { rotate, flipX, flipY, straighten } = value as Fields
  const turn = { rotate, flipX, flipY, straighten } as Turn
  try {
    orientation({ width: 1, height: 1 }, turn)
  } catch {
    throw invalid()
  }
  if (![flipX, flipY].every((flip) => flip === undefined || typeof flip === 'boolean')) throw invalid()
  if (straighten !== undefined && typeof straighten !== 'number') throw invalid()
  return changing(turn)
}

/** The square around the subject that version 1 framed, or around the whole photo without one. */
function subjectSquare({ width, height, data }: Bitmap) {
  let [left, top, right, bottom] = [width, height, 0, 0]
  for (let i = 0; i < width * height; i++) {
    if (data[i * 4 + 3]! < 24) continue
    const [x, y] = [i % width, Math.floor(i / width)]
    ;[left, top, right, bottom] = [Math.min(left, x), Math.min(top, y), Math.max(right, x + 1), Math.max(bottom, y + 1)]
  }
  if (right <= left) {
    const size = Math.max(width, height)
    return { x: (width - size) / 2, y: (height - size) / 2, size }
  }
  const span = Math.max(right - left, bottom - top)
  const size = span + 2 * Math.round((span * 0.045) / (1 - 2 * 0.045))
  return { x: (left + right - size) / 2, y: (top + bottom - size) / 2, size }
}

/** The square crop that a locked version 1 frame stands for: its base, zoomed and moved. */
function lockedSquare(value: unknown) {
  const { base, x, y, zoom } = (value ?? {}) as Fields
  const from = (base ?? {}) as Fields
  const numbers = [from.x, from.y, from.size, x, y, zoom]
  if (!numbers.every((each) => typeof each === 'number' && Number.isFinite(each))) throw invalid()
  const [left, top, side, across, down, scale] = numbers as number[]
  if (side! < 1 || scale! < 1) throw invalid()
  const size = (side! * 100) / scale!
  return { x: left! + (side! - size) / 2 + (side! * across!) / 200, y: top! + (side! - size) / 2 + (side! * down!) / 200, size }
}

/** The shapes a version 1 project could hold. */
const oldAspects = ['original', '1:1', '4:5', '9:16', '3:2', '16:9'] as const
type OldAspect = (typeof oldAspects)[number]

/** What version 1 drew: a square around the subject or locked by hand, widened or narrowed to the aspect. */
function oldFrame(photo: Bitmap, mask: Mask | undefined, aspect: OldAspect, locked: unknown): Frame {
  if (!locked && !mask) return { aspect, crop: framing(photo, aspect, true) }
  const square = locked ? lockedSquare(locked) : subjectSquare(masked(photo, mask))
  const [across, down] = aspect === 'original' ? [photo.width, photo.height] : aspect.split(':').map(Number)
  const shape = across! / down!
  // Without a cutout the crop stays inside the square, and with one it grows around it.
  const [wide, high] = mask ? [Math.max(1, shape), Math.max(1, 1 / shape)] : [Math.min(1, shape), Math.min(1, 1 / shape)]
  const [width, height] = [square.size * wide, square.size * high]
  return {
    aspect,
    crop: { x: square.x + (square.size - width) / 2, y: square.y + (square.size - height) / 2, width, height },
  }
}

/** The recipe that draws what version 1 drew, which neither adjusted exposure nor brought out faces. */
function oldRecipe({ style, columns, palette, colorMode, paletteSize }: Fields): unknown {
  const { background, ink, accent } = (palette ?? {}) as Fields
  return {
    version: 1,
    adjust: { auto: false },
    faceDetail: 0,
    style: { id: style, params: columns === null || columns === undefined ? {} : { columns } },
    color: { mode: colorMode ?? 'palette', background, ink, ...(accent ? { accent } : {}), count: paletteSize ?? 8 },
  }
}

function recipeOf(input: unknown): Recipe {
  try {
    return parseRecipe(input)
  } catch {
    throw new ProjectError('The project holds a look that this version cannot draw.')
  }
}

/**
 * Opens versions 1 to 5. `photo` is the image file to open as the project's photo. A background
 * picture is decoded as one that was chosen is, unless `given` says how pictures are.
 */
export async function readProject(file: Blob, given?: Decode): Promise<Project & { photo: Blob }> {
  const decode = given ?? decodePixels
  if (file.size > maxBytes) throw tooLarge()
  let fields: Fields
  try {
    fields = JSON.parse(await file.text()) as Fields
  } catch {
    throw invalid()
  }
  if (fields?.format !== format) throw invalid()
  if (![1, 2, 3, 4, 5].includes(fields.version as number)) {
    throw new ProjectError('This project was made by a newer version of ASCII Portraitator.')
  }
  const old = fields.version === 1
  const saved = (old ? fields.photo : fields) as Fields | undefined
  const name = saved?.name
  if (typeof name !== 'string' || !name.trim() || name.length > 255) throw invalid()

  const photo = await blobOf(old ? saved!.png : fields.photo, old ? ['image/png'] : ['image/png', 'image/jpeg'])
  const pixels = await decode(await withinLimit(photo))
  const edit = (old ? fields.edit : fields) as Fields | undefined
  if (!edit) throw invalid()
  const cutout = old ? (fields.maskEnabled ?? true) === true : fields.cutout === true
  const stored = old ? (cutout ? edit.mask : null) : edit.mask
  const mask = stored
    ? maskOf(await decode(await withinLimit(await blobOf(stored, ['image/png']))), pixels, old ? 3 : 0)
    : undefined

  let framed: Frame | undefined
  if (old) {
    const aspect = (fields.aspect ?? '1:1') as OldAspect
    if (!oldAspects.includes(aspect)) throw invalid()
    framed = oldFrame(pixels, mask, aspect, edit.frame)
  } else {
    framed = checkedFrame(fields.frame)
  }
  const turn = old ? undefined : checkedTurn(fields.turn)
  const picture =
    !old && fields.picture
      ? await blobOf(fields.picture, ['image/png', 'image/jpeg'])
          .then(withinLimit)
          .then(given ?? decodePicture)
          .catch((error: unknown) => void console.warn('The background picture is left out', error))
      : undefined
  const frame = framed && bounded(framed, turnedSize(pixels, turn))
  const read = { name, photo, mask, cutout, frame, turn, picture }
  if (fields.version === 5) {
    const pictures = await picturesOfFile(fields.pictures, given ?? decodePicture)
    return { ...read, ...(pictures && { pictures }), recipe: recipeOf(fields.recipe), ...canvasOfFile(fields) }
  }
  if (fields.version === 3 || fields.version === 4) return { ...read, ...branchesOf(fields) }
  if (!old && (fields.bypassed || fields.positions)) {
    const bypassed = fields.bypassed ? [fields.bypassed] : []
    return { ...read, ...branchesOf({ branches: [fields.recipe], selected: 0, bypassed, positions: fields.positions ?? {} }) }
  }
  return { ...read, recipe: recipeOf(old ? oldRecipe(fields) : fields.recipe) }
}

async function picturesOfFile(value: unknown, decode: Decode) {
  if (value === undefined) return
  if (typeof value !== 'object' || value === null) throw invalid()
  const pictures = Object.entries(value)
  if (pictures.length > mostNodes || pictures.some(([name]) => name.length > 40)) throw invalid()
  const decoded: [string, Bitmap | Picture][] = []
  // One after another: each takes a worker and the pixels of a photo.
  for (const [name, url] of pictures) {
    let file: Blob | undefined
    try {
      file = await blobOf(url, ['image/png', 'image/jpeg', 'image/webp'])
      // Refused before any of its pixels is decoded where it is too large to hold.
      decoded.push([name, await decode(await withinLimit(file))])
    } catch (error) {
      console.warn('A picture of the project cannot be opened', error)
      if (file) decoded.push([name, unopened(file)])
    }
  }
  return Object.fromEntries(decoded)
}

function canvasOfFile({ canvas, marks }: Fields): Pick<Project, 'canvas' | 'marks'> {
  try {
    return { canvas: readCanvas(canvas), marks: readMarks(marks) }
  } catch {
    throw new ProjectError('The project holds a canvas that this version cannot draw.')
  }
}

function branchesOf(fields: Fields): Pick<Project, 'recipe' | 'branches' | 'positions'> {
  try {
    const branches = readBranches(fields, (recipe) => ({ kind: 'opened', id: '', opened: { name: 'Saved project', recipe } }))
    const selected = branches.list.find(({ id }) => id === branches.selected)!
    return { recipe: selected.recipe, branches: fields as unknown as SavedBranches, positions: readPositions(fields.positions) }
  } catch {
    throw new ProjectError('The project holds branches that this version cannot draw.')
  }
}
