/**
 * Finds faces with BlazeFace short range, which sees a square of 128 pixels and expects faces
 * that fill a good part of it. Smaller faces are found by also showing it parts of the photo.
 */
import { resample, type Bitmap, type Rect } from '../engine'
import type { Face, Point } from './types'

export const inputSize = 128

/** The model's two outputs for one input: 16 numbers and one score for each anchor. */
export interface Detections {
  regressors: Float32Array
  classificators: Float32Array
}

/** Runs the model on one [1, 128, 128, 3] input with values from -1 to 1. */
export type Model = (input: Float32Array) => Promise<Detections>

/** Where each prediction is measured from, as a share of the input: two grids, 896 in all. */
const anchors: readonly Point[] = [
  [16, 2],
  [8, 6],
].flatMap(([cells, perCell]) =>
  Array.from({ length: cells! * cells! * perCell! }, (_, i) => {
    const cell = Math.floor(i / perCell!)
    return { x: ((cell % cells!) + 0.5) / cells!, y: (Math.floor(cell / cells!) + 0.5) / cells! }
  }),
)

/** What a box must score to be looked at again, and what that closer look must score to keep it. */
const candidateScore = 0.6
const faceScore = 0.75

async function look(model: Model, image: Bitmap, window: Rect): Promise<Face[]> {
  const pixels = resample(image, inputSize, inputSize, window).data
  const input = new Float32Array(inputSize * inputSize * 3)
  for (let i = 0; i < input.length; i++) input[i] = pixels[i + Math.floor(i / 3)]! / 127.5 - 1
  const { regressors, classificators } = await model(input)
  return anchors.flatMap((anchor, i) => {
    const score = 1 / (1 + Math.exp(-classificators[i]!))
    if (score < candidateScore) return []
    const value = (n: number) => regressors[i * 16 + n]! / inputSize
    const point = (n: number): Point => ({
      x: window.x + (anchor.x + value(n)) * window.width,
      y: window.y + (anchor.y + value(n + 1)) * window.height,
    })
    const center = point(0)
    const width = value(2) * window.width
    const height = value(3) * window.height
    const [first, second] = [point(4), point(6)]
    const mouth = point(10)
    const numbers = [center, first, second, mouth].flatMap(({ x, y }) => [x, y])
    if (!(width > 0 && height > 0 && [...numbers, width, height].every(Number.isFinite))) return []
    return {
      box: { x: center.x - width / 2, y: center.y - height / 2, width, height },
      eyes: first.x < second.x ? [first, second] : [second, first],
      mouth,
      score,
    } satisfies Face
  })
}

/** How much two boxes over one face overlap at least, as `overlap` measures it. */
const sameFace = 0.4

/** How much of the smaller box lies in the other one. */
function overlap(a: Rect, b: Rect): number {
  const width = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x)
  const height = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y)
  if (width <= 0 || height <= 0) return 0
  return (width * height) / Math.min(a.width * a.height, b.width * b.height)
}

/** One face for every group of boxes over the same place: their average, weighted by score. */
export function merge(found: readonly Face[]): Face[] {
  let rest = [...found].sort((a, b) => b.score - a.score)
  const faces: Face[] = []
  while (rest.length) {
    const best = rest[0]!
    const group = rest.filter((face) => face === best || overlap(face.box, best.box) > sameFace)
    rest = rest.filter((face) => !group.includes(face))
    const total = group.reduce((sum, face) => sum + face.score, 0)
    const mean = (value: (face: Face) => number) => group.reduce((sum, face) => sum + value(face) * face.score, 0) / total
    const point = (of: (face: Face) => Point): Point => ({ x: mean((f) => of(f).x), y: mean((f) => of(f).y) })
    faces.push({
      box: {
        x: mean((f) => f.box.x),
        y: mean((f) => f.box.y),
        width: mean((f) => f.box.width),
        height: mean((f) => f.box.height),
      },
      eyes: [point((f) => f.eyes[0]), point((f) => f.eyes[1])],
      mouth: point((f) => f.mouth),
      score: best.score,
    })
  }
  return faces
}

/** The most parts of a photo looked at in one size, which ordinary photos stay far below. */
const mostWindows = 48

/** The furthest apart windows may be, as a share of their side, so that small faces stay whole in one. */
const widestStep = 0.6

/**
 * Squares of `side` pixels that cover the photo, each overlapping the next by half or more. A long,
 * narrow photo that would need too many gets them a little further apart, or else larger.
 */
function windows(image: Bitmap, side: number): Rect[] {
  const needed = (length: number, step: number) => Math.max(1, Math.ceil((length - side) / (step * side)) + 1)
  let across = needed(image.width, 0.5)
  let down = needed(image.height, 0.5)
  if (across * down > mostWindows) {
    if (across > down) across = Math.floor(mostWindows / down)
    else down = Math.floor(mostWindows / across)
    if (across < needed(image.width, widestStep) || down < needed(image.height, widestStep)) return windows(image, side * 1.25)
  }
  const along = (length: number, count: number) =>
    Array.from({ length: count }, (_, i) => (count === 1 ? (length - side) / 2 : (i * (length - side)) / (count - 1)))
  return along(image.height, down).flatMap((y) => along(image.width, across).map((x) => ({ x, y, width: side, height: side })))
}

/** A square around the middle of the box, `scale` times as large as its longer side. */
function around({ x, y, width, height }: Rect, scale: number): Rect {
  const side = Math.max(width, height) * scale
  return { x: x + (width - side) / 2, y: y + (height - side) / 2, width: side, height: side }
}

/** The faces of the photo, the largest first. */
export async function findFaces(model: Model, image: Bitmap): Promise<Face[]> {
  const long = Math.max(image.width, image.height)
  const short = Math.min(image.width, image.height)
  const views = [long, short, short / 2].flatMap((side) => windows(image, side))
  const found: Face[] = []
  for (const view of views) found.push(...(await look(model, image, view)))
  const faces: Face[] = []
  for (const candidate of merge(found)) {
    // With the face filling the input, patterns that only resemble one score low, and the eyes
    // and mouth are placed more closely.
    const close = merge(await look(model, image, around(candidate.box, 2)))
    const face = close.find((each) => each.score >= faceScore && overlap(each.box, candidate.box) > sameFace)
    // Two candidates can turn out to be one face.
    if (face && !faces.some((each) => overlap(each.box, face.box) > sameFace)) faces.push(face)
  }
  return faces.sort(largestFirst)
}

const largestFirst = (a: Face, b: Face) => b.box.width * b.box.height - a.box.width * a.box.height

/**
 * The faces of two looks at one photo, the largest first: of two over one face the surer, and every
 * face that only one of the looks has. Of equally sure ones that of the first look is kept.
 */
export function surestFaces(first: readonly Face[], second: readonly Face[]): Face[] {
  const faces: Face[] = []
  for (const face of [...first, ...second].sort((a, b) => b.score - a.score)) {
    if (!faces.some((each) => overlap(each.box, face.box) > sameFace)) faces.push(face)
  }
  return faces.sort(largestFirst)
}
