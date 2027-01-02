/** The renderers of what the editor shows. */
import { createRenderer, RecipeError, type Photo, type Renderer } from '../engine'
import { registry } from '../effects'
import { shrink, supportsWebGl2 } from './bitmaps'
import type { Channel, Message, Reply } from './render'

const held = new Map<number, unknown>()
/** Pixels that are still arriving, which nothing can draw from yet. */
const arriving = new Map<number, Extract<Message, { type: 'open' }> & { data: Uint8Array<ArrayBuffer>; left: number }>()

function take({ key, at, data }: Extract<Message, { type: 'part' }>) {
  const pixels = arriving.get(key)
  if (!pixels) return
  pixels.data.set(new Uint8Array(data), at)
  if ((pixels.left -= data.byteLength) > 0) return
  arriving.delete(key)
  const { width, height, clamped } = pixels
  const { buffer } = pixels.data
  held.set(key, clamped ? new ImageData(new Uint8ClampedArray(buffer), width, height) : { width, height, data: pixels.data })
}
const renderers = new Map<Channel, Renderer>()
/** Settles once a channel has drawn all it was asked for. */
const drawing = new Map<Channel, Promise<unknown>>()
const watching = new Map<Channel, { canvas: EventTarget; lost: () => void }>()

const reply = (message: Reply, transfer: Transferable[] = []) => self.postMessage(message, { transfer })

function unwatch(channel: Channel) {
  const last = watching.get(channel)
  last?.canvas.removeEventListener('webglcontextlost', last.lost)
  watching.delete(channel)
}

/** Tells the page of a context lost between two renderings, after which the renderer makes another. */
function watch(channel: Channel, renderer: Renderer) {
  const { canvas } = renderer.context
  if (watching.get(channel)?.canvas === canvas) return
  unwatch(channel)
  const lost = () => reply({ type: 'lost', channel })
  canvas.addEventListener('webglcontextlost', lost)
  watching.set(channel, { canvas, lost })
}

/** How many of the pictured pixels have each brightness, as the eye weighs the colors. */
function brightnesses(picture: ImageBitmap) {
  const context = new OffscreenCanvas(picture.width, picture.height).getContext('2d', { willReadFrequently: true })!
  context.drawImage(picture, 0, 0)
  const { data } = context.getImageData(0, 0, picture.width, picture.height)
  const counts = new Uint32Array(256)
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3]) counts[Math.round(0.2126 * data[i]! + 0.7152 * data[i + 1]! + 0.0722 * data[i + 2]!)]!++
  }
  return counts
}

async function draw({ id, channel, photo, recipe, count, options: { edge, ...options } }: Extract<Message, { type: 'draw' }>) {
  let renderer = renderers.get(channel)
  if (!renderer) renderers.set(channel, (renderer = createRenderer(registry)))
  const { image, mask, faces, picture: behind, pictures, crop, turn } = photo
  try {
    watch(channel, renderer)
    let picture = await renderer.renderBitmap(
      {
        image: held.get(image),
        ...(mask !== undefined && { mask: held.get(mask) }),
        ...(faces !== undefined && { faces: held.get(faces) }),
        ...(behind !== undefined && { picture: held.get(behind) }),
        ...(crop && { crop }),
        ...(turn && { turn }),
        ...(pictures && { pictures: Object.fromEntries(Object.entries(pictures).map(([name, key]) => [name, held.get(key)])) }),
      } as Photo,
      recipe,
      options,
    )
    // The renderer replaces a context that was lost while it drew.
    watch(channel, renderer)
    // The preview is timed by what it kept the graphics processor for, which also holds back the next one.
    const ms = channel === 'preview' ? await renderer.finished() : undefined
    if (edge) {
      const small = shrink(picture, edge)
      picture.close()
      picture = small
    }
    if (count) {
      const counts = brightnesses(picture)
      picture.close()
      return reply({ type: 'counted', id, counts }, [counts.buffer])
    }
    reply({ type: 'drawn', id, picture, ...(ms !== undefined && { ms }) }, [picture])
  } catch (error) {
    // A rendering that failed discards its context, which is no loss of its own.
    unwatch(channel)
    const message = error instanceof Error ? error.message : String(error)
    if (!(error instanceof RecipeError)) return reply({ type: 'failed', id, message })
    // Without the field's name, which the page puts back.
    reply({ type: 'failed', id, field: error.field, message: message.slice(error.field.length + 2) })
  }
}

self.onmessage = ({ data }: MessageEvent<Message>) => {
  if (data.type === 'put') held.set(data.key, data.value)
  else if (data.type === 'open') arriving.set(data.key, { ...data, data: new Uint8Array(data.bytes), left: data.bytes })
  else if (data.type === 'part') take(data)
  else if (data.type === 'drop') {
    arriving.delete(data.key)
    held.delete(data.key)
  }
  else if (data.type === 'dispose') {
    unwatch(data.channel)
    const renderer = renderers.get(data.channel)
    renderers.delete(data.channel)
    // A renderer disposed of while it draws would make itself another context, and keep it.
    void Promise.resolve(drawing.get(data.channel)).then(() => renderer?.dispose())
  } else {
    const { channel } = data
    // Resolves to nothing, so that no drawing holds on to the ones before it.
    const next: Promise<void> = Promise.allSettled([drawing.get(channel), draw(data)]).then(() => {
      if (drawing.get(channel) === next) drawing.delete(channel)
    })
    drawing.set(channel, next)
  }
}

reply({ type: 'ready', supported: supportsWebGl2() })
