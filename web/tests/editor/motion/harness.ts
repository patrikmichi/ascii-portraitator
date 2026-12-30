import { ALL_FORMATS, BlobSource, CanvasSink, Input } from 'mediabunny'
import '../../looks/harness'
import { animate, pixelsOf, type AnimationSettings } from '../../../src/editor/export/animate'
import { groundOf } from '../../../src/engine'
import { toSvg } from '../../../src/export'

const { engine, effects } = window.studio
const { motions, photo } = window.gallery

/** Average difference of the color bytes. */
function difference(a: Uint8ClampedArray, b: Uint8ClampedArray): number {
  let total = 0
  for (let i = 0; i < a.length; i += 4) {
    for (let channel = 0; channel < 3; channel++) total += Math.abs(a[i + channel]! - b[i + channel]!)
  }
  return total / ((a.length / 4) * 3)
}

/** The video of a file as it is played: its size, and each frame's pixels handed to `each`. */
async function read(blob: Blob, each: (data: Uint8ClampedArray, index: number) => void | Promise<void>) {
  const input = new Input({ formats: ALL_FORMATS, source: new BlobSource(blob) })
  const video = (await input.getPrimaryVideoTrack())!
  const width = await video.getDisplayWidth()
  const height = await video.getDisplayHeight()
  let frames = 0
  for await (const { canvas } of new CanvasSink(video).canvases()) {
    await each((canvas as OffscreenCanvas).getContext('2d')!.getImageData(0, 0, width, height).data, frames++)
  }
  return { width, height, frames, seconds: await input.computeDuration() }
}

/** How far an exported motion is from the frames it was made of, on average and in its worst frame. */
async function quality(portrait: string, id: string, settings: AnimationSettings) {
  const { recipe } = motions.find((each) => each.id === id)!
  const sitter = await photo(portrait)
  const file = await animate(sitter, recipe, settings, new AbortController().signal, () => {})
  const renderer = engine.createRenderer(effects.registry)
  const { width, height } = pixelsOf(sitter, settings.edge)
  const context = new OffscreenCanvas(width, height).getContext('2d', { willReadFrequently: true })!
  const count = (recipe.motion?.seconds ?? engine.loopSeconds.default) * settings.fps
  const found: number[] = []
  const video = await read(file, async (data, index) => {
    const source = await renderer.renderBitmap(sitter, recipe, { size: settings.edge, phase: index / count })
    context.fillStyle = groundOf(renderer.parse(recipe))
    context.fillRect(0, 0, width, height)
    context.drawImage(source, 0, 0)
    source.close()
    // A video has even sides.
    found.push(difference(data, context.getImageData(0, 0, width - (width % 2), height - (height % 2)).data))
  })
  renderer.dispose()
  return { count, frames: video.frames, mean: found.reduce((sum, each) => sum + each, 0) / found.length, worst: Math.max(...found) }
}

/** The difference of frame `frame` of a file from a picture of the same size, both as data URLs. */
async function frameAgainst(file: string, frame: number, picture: string) {
  const bitmap = await createImageBitmap(await (await fetch(picture)).blob())
  const context = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d', { willReadFrequently: true })!
  context.drawImage(bitmap, 0, 0)
  const shown = context.getImageData(0, 0, bitmap.width, bitmap.height).data
  let found: number | undefined
  const video = await read(await (await fetch(file)).blob(), (data, index) => {
    if (index === frame) found = difference(data, shown.subarray(0, data.length))
  })
  return { difference: found!, width: video.width, height: video.height, frames: video.frames, seconds: video.seconds, shown: [bitmap.width, bitmap.height] }
}

/**
 * How far the SVG of a motion standing at `phase` is from the picture of that moment, and how far
 * the SVG of its still picture is from it.
 */
async function vectors(portrait: string, id: string, phase: number) {
  const recipe = { ...motions.find((each) => each.id === id)!.recipe, post: [] }
  const sitter = await photo(portrait)
  const renderer = engine.createRenderer(effects.registry)
  const { width, height } = pixelsOf(sitter, 800)
  const context = new OffscreenCanvas(width, height).getContext('2d', { willReadFrequently: true })!
  const read = (source: CanvasImageSource) => {
    context.fillStyle = groundOf(renderer.parse(recipe))
    context.fillRect(0, 0, width, height)
    context.drawImage(source, 0, 0, width, height)
    return context.getImageData(0, 0, width, height).data
  }
  const picture = read(await renderer.renderBitmap(sitter, recipe, { size: 800, phase }))
  const written = async (at?: number) => {
    const { svg } = await toSvg(renderer, sitter, recipe, { size: 800, phase: at })
    const image = new Image()
    image.src = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }))
    await image.decode()
    // The font inside the file is ready a moment after the picture is.
    await new Promise((resolve) => setTimeout(resolve, 200))
    return difference(read(image), picture)
  }
  const found = { paused: await written(phase), still: await written() }
  renderer.dispose()
  return found
}

const harness = { quality, frameAgainst, vectors }

declare global {
  interface Window {
    animation: typeof harness
  }
}

window.animation = harness
