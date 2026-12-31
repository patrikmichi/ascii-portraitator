import * as effects from '../../src/effects'
import * as engine from '../../src/engine'
import * as looks from '../../src/looks'
import * as shapes from '../../src/engine/shapeMatch'
import * as output from '../../src/export'
import { detectFaces } from '../../src/portrait'
import { portrait } from './fixture'

/** A recipe of the shipped effects with automatic adjustment off, so that tests say when it is on. */
function recipe(style: string, changes: Record<string, unknown> = {}): engine.Recipe {
  const { params, adjust, ...rest } = changes
  return effects.parseRecipe({
    version: 1,
    style: { id: style, params },
    adjust: { auto: false, ...(adjust as object | undefined) },
    ...rest,
  })
}

/** Average color of each cell of a grid laid over the image. */
const cellColors = (image: engine.Bitmap, columns: number, rows: number) => engine.resample(image, columns, rows)

/**
 * How far the colors of two images of one size are apart, pixel by pixel, on the worst channel.
 * `beyond` is the share of pixels further apart than `limit`.
 */
function compare(a: engine.Bitmap, b: engine.Bitmap, limit = 0) {
  if (a.width !== b.width || a.height !== b.height) {
    throw new Error(`sizes differ: ${a.width}×${a.height} and ${b.width}×${b.height}`)
  }
  const differences: number[] = []
  for (let i = 0; i < a.data.length; i += 4) {
    differences.push(Math.max(...[0, 1, 2, 3].map((c) => Math.abs(a.data[i + c]! - b.data[i + c]!))))
  }
  differences.sort((x, y) => x - y)
  return {
    differing: differences.filter(Boolean).length,
    mean: differences.reduce((sum, each) => sum + each, 0) / differences.length,
    beyond: differences.filter((each) => each > limit).length / differences.length,
    max: differences.at(-1)!,
  }
}

async function png({ width, height, data }: engine.Bitmap): Promise<string> {
  const canvas = new OffscreenCanvas(width, height)
  canvas.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(data), width, height), 0, 0)
  const bytes = new Uint8Array(await (await canvas.convertToBlob()).arrayBuffer())
  let binary = ''
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(binary)
}

async function decode(blob: Blob): Promise<ImageData> {
  const bitmap = await createImageBitmap(blob, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' })
  const context = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d', { willReadFrequently: true })!
  context.drawImage(bitmap, 0, 0)
  return context.getImageData(0, 0, bitmap.width, bitmap.height)
}

const load = async (base64: string) => decode(await (await fetch(`data:image/png;base64,${base64}`)).blob())

/** Images next to each other, scaled to one height, for looking at. */
function row(images: engine.Bitmap[], height: number): engine.Bitmap {
  const scaled = images.map((image) =>
    engine.resample(image, Math.round((image.width * height) / image.height), height),
  )
  const width = scaled.reduce((sum, image) => sum + image.width + 8, -8)
  const data = new Uint8ClampedArray(width * height * 4).fill(255)
  let left = 0
  for (const image of scaled) {
    for (let y = 0; y < height; y++) {
      data.set(image.data.subarray(y * image.width * 4, (y + 1) * image.width * 4), (y * width + left) * 4)
    }
    left += image.width + 8
  }
  return { width, height, data }
}

/** The page of the command line and what a photo goes through on its way there. */
const headless = async () => ({
  ...(await import('../../src/headless/photo')),
  ...(await import('../../src/masking')),
  ...(await import('../../src/masking/decode')),
  ...(await import('../../src/editor/background/picture')),
  ...(await import('../../src/headless/main')),
})

const studio = { engine, looks, shapes, effects, output, detectFaces, recipe, cellColors, compare, png, load, decode, row, portrait, headless }

declare global {
  interface Window {
    studio: typeof studio
  }
}

window.studio = studio
