/** The renderers of what the editor shows. */
import { createRenderer, RecipeError, type Photo, type Renderer } from '../engine'
import { registry } from '../effects'
import { shrink, supportsWebGl2 } from './bitmaps'
import type { Channel, Message, Reply } from './render'

const held = new Map<number, unknown>()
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
  const { image, mask, faces, crop } = photo
  try {
    watch(channel, renderer)
    let picture = await renderer.renderBitmap(
      {
        image: held.get(image),
        ...(mask !== undefined && { mask: held.get(mask) }),
        ...(faces !== undefined && { faces: held.get(faces) }),
        ...(crop && { crop }),
      } as Photo,
      recipe,
      options,
    )
    // The renderer replaces a context that was lost while it drew.
    watch(channel, renderer)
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
    reply({ type: 'drawn', id, picture }, [picture])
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
  else if (data.type === 'drop') held.delete(data.key)
  else if (data.type === 'dispose') {
    unwatch(data.channel)
    const renderer = renderers.get(data.channel)
    renderers.delete(data.channel)
    // A renderer disposed of while it draws would make itself another context, and keep it.
    void Promise.resolve(drawing.get(data.channel)).then(() => renderer?.dispose())
  } else drawing.set(data.channel, Promise.allSettled([drawing.get(data.channel), draw(data)]))
}

reply({ type: 'ready', supported: supportsWebGl2() })
