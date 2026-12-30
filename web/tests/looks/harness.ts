import '../rendering/harness'
import { styleGroups } from '../../src/effects'
import type { Photo, Recipe } from '../../src/engine'
import { looks, motions, shuffle } from '../../src/looks'
import { modnetProvider } from '../../src/masking'

const { engine, effects, detectFaces, decode } = window.studio
const renderer = engine.createRenderer(effects.registry)
const cutout = modnetProvider()
const photos = new Map<string, Promise<Photo>>()

async function load(name: string): Promise<Photo> {
  const image = await decode(await (await fetch(`/tests/portraits/${name}.jpg`)).blob())
  const { signal } = new AbortController()
  return { image, faces: await detectFaces(image, signal), mask: await cutout.mask(image, signal) }
}

/** A review portrait with its cutout and faces, which are found once. */
function photo(name: string): Promise<Photo> {
  let found = photos.get(name)
  if (!found) photos.set(name, (found = load(name)))
  return found
}

const render = async (name: string, recipe: Recipe, size: number) =>
  (await renderer.render(await photo(name), recipe, { size })).image

/** A smaller copy as WebP. Clear places show a checkerboard. */
async function thumbnail(image: ImageData, size: number): Promise<string> {
  const scale = size / Math.max(image.width, image.height)
  const canvas = new OffscreenCanvas(Math.round(image.width * scale), Math.round(image.height * scale))
  const context = canvas.getContext('2d')!
  for (let y = 0; y < canvas.height; y += 12) {
    for (let x = 0; x < canvas.width; x += 12) {
      context.fillStyle = (x + y) % 24 ? '#d8d8d8' : '#ffffff'
      context.fillRect(x, y, 12, 12)
    }
  }
  context.imageSmoothingQuality = 'high'
  context.drawImage(await createImageBitmap(image), 0, 0, canvas.width, canvas.height)
  return webp(canvas)
}

async function webp(canvas: OffscreenCanvas): Promise<string> {
  const blob = await canvas.convertToBlob({ type: 'image/webp', quality: 0.82 })
  const bytes = new Uint8Array(await blob.arrayBuffer())
  let binary = ''
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(binary)
}

/** Frames a row of the image that holds a loop. */
const across = 12

/** Every frame of a moving recipe's loop at `rate` a second, side by side and row by row in one WebP. */
async function loop(name: string, recipe: Recipe, size: number, rate: number): Promise<{ image: string; frames: number }> {
  const frames = (recipe.motion?.seconds ?? engine.loopSeconds.default) * rate
  let sheet: OffscreenCanvas | undefined
  for (let i = 0; i < frames; i++) {
    const frame = await renderer.renderBitmap(await photo(name), recipe, { size, phase: i / frames })
    sheet ??= new OffscreenCanvas(frame.width * across, frame.height * Math.ceil(frames / across))
    sheet.getContext('2d')!.drawImage(frame, (i % across) * frame.width, Math.floor(i / across) * frame.height)
    frame.close()
  }
  return { image: await webp(sheet!), frames }
}

/** How far apart the darkest and lightest tones are, 0 to 1, leaving out 2% at each end. Clear places count as white. */
function range({ data }: ImageData): number {
  const counts = new Uint32Array(256)
  for (let i = 0; i < data.length; i += 4) {
    const alpha = data[i + 3]! / 255
    const light = engine.luma([data[i]!, data[i + 1]!, data[i + 2]!]) * alpha + (1 - alpha)
    counts[Math.round(light * 255)]!++
  }
  const at = (share: number) => {
    let sum = 0
    let level = 0
    while (level < 255 && (sum += counts[level]!) < (share * data.length) / 4) level++
    return level / 255
  }
  return at(0.98) - at(0.02)
}

const gallery = { looks, motions, shuffle, styleGroups, photo, render, loop, across, thumbnail, range }

declare global {
  interface Window {
    gallery: typeof gallery
  }
}

window.gallery = gallery
