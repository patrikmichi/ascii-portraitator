/**
 * Draws for the screen in a worker, so that the page stays free for the pointer. Where a worker
 * cannot have WebGL2, the page draws.
 */
import { createRenderer, RecipeError, type AnyRecipe, type Photo, type Picturable, type RenderOptions } from '../engine'
import { registry } from '../effects'
import { shrink, type Picture } from './bitmaps'

/** Each has a renderer of its own, so that look previews do not undo what the preview keeps between changes. */
export type Channel = 'preview' | 'thumbnail' | 'histogram'

export interface DrawOptions extends RenderOptions {
  /** Shrinks the finished picture until its shorter edge is this long. */
  edge?: number
}

/** A photo's parts by the keys they were sent under. */
export interface SentPhoto {
  image: number
  mask?: number | undefined
  faces?: number | undefined
  picture?: number | undefined
  /** The pictures that the image nodes of a graph name. */
  pictures?: Record<string, number>
  crop?: Photo['crop']
  turn?: Photo['turn']
}

export type Message =
  | { type: 'put'; key: number; value: unknown }
  /** Pixels too large to copy in one task: announced first, then sent a strip at a time. */
  | { type: 'open'; key: number; width: number; height: number; bytes: number; clamped: boolean }
  | { type: 'part'; key: number; at: number; data: ArrayBuffer }
  | { type: 'drop'; key: number }
  | { type: 'dispose'; channel: Channel }
  | { type: 'draw'; id: number; channel: Channel; photo: SentPhoto; recipe: Picturable; options: DrawOptions; count: boolean }

export type Reply =
  | { type: 'ready'; supported: boolean }
  | { type: 'drawn'; id: number; picture: ImageBitmap; ms?: number }
  | { type: 'counted'; id: number; counts: Uint32Array }
  | { type: 'failed'; id: number; message: string; field?: string }
  | { type: 'lost'; channel: Channel }

interface Waiting {
  /** A picture, or the counts of its brightnesses when those were asked for. */
  resolve(answer: ImageBitmap | Uint32Array): void
  reject(error: Error): void
  /** Told how long the graphics processor took over a picture, where that was measured. */
  timed?: ((ms: number) => void) | undefined
}

/** Bytes copied for the worker in one task, which takes a millisecond or so. */
const strip = 4 * 1024 * 1024

interface Pixels {
  width: number
  height: number
  data: Uint8Array | Uint8ClampedArray
}

const large = (value: object): value is Pixels =>
  'data' in value && ArrayBuffer.isView(value.data) && value.data.byteLength > strip

/** Told when a channel's context is lost between two renderings. */
const losses: Record<Channel, EventTarget> = { preview: new EventTarget(), thumbnail: new EventTarget(), histogram: new EventTarget() }
let unavailable = typeof Worker === 'undefined'
let running: ReturnType<typeof start> | undefined

function start() {
  const worker = new Worker(new URL('./render.worker.ts', import.meta.url), { type: 'module' })
  /** What still has to go, behind which every later message waits its turn. */
  let queue: Promise<void> | undefined
  const later = (step: () => void | Promise<void>) => {
    const next = (queue ?? Promise.resolve()).then(step).catch((error) => console.error(error))
    queue = next
    void next.then(() => {
      if (queue === next) queue = undefined
    })
  }
  const post = (message: Message) => (queue ? later(() => worker.postMessage(message)) : worker.postMessage(message))
  /** Copies pixels a strip a task, so that the page answers the pointer in between. */
  const copy = (key: number, { width, height, data }: Pixels) => {
    post({ type: 'open', key, width, height, bytes: data.byteLength, clamped: data instanceof Uint8ClampedArray })
    later(async () => {
      for (let at = 0; at < data.byteLength; at += strip) {
        await new Promise((resolve) => setTimeout(resolve))
        const part = new Uint8Array(data.buffer, data.byteOffset + at, Math.min(strip, data.byteLength - at)).slice().buffer
        worker.postMessage({ type: 'part', key, at, data: part } satisfies Message, [part])
      }
    })
  }
  const waiting = new Map<number, Waiting>()
  const keys = new WeakMap<object, number>()
  /** The keys each channel last drew from, which is all the worker holds. */
  const held: Record<Channel, number[]> = { preview: [], thumbnail: [], histogram: [] }
  const holds = (key: number) => Object.values(held).some((keys) => keys.includes(key))
  let count = 0
  let settle: (supported: boolean) => void
  let settled = false
  const ready = new Promise<boolean>((resolve) => {
    settle = (supported) => {
      settled = true
      unavailable ||= !supported
      resolve(supported)
    }
  })

  worker.onmessage = ({ data }: MessageEvent<Reply>) => {
    if (data.type === 'ready') return settle(data.supported)
    if (data.type === 'lost') return void losses[data.channel].dispatchEvent(new Event('webglcontextlost'))
    const asked = waiting.get(data.id)
    waiting.delete(data.id)
    if (data.type === 'drawn') {
      if (data.ms !== undefined) asked?.timed?.(data.ms)
      return asked?.resolve(data.picture)
    }
    if (data.type === 'counted') return asked?.resolve(data.counts)
    asked?.reject(data.field === undefined ? new Error(data.message) : new RecipeError(data.field, data.message))
  }
  // A worker that never started is not tried again; one that stopped later is replaced.
  worker.onerror = (event) => {
    if (!settled) settle(false)
    worker.terminate()
    running = undefined
    for (const { reject } of waiting.values()) reject(new Error(event.message || 'The drawing worker stopped.'))
    waiting.clear()
  }

  /** The key of a part of a photo, which is sent once for as long as something draws from it. */
  const send = (value: object | undefined, now: number[]): number | undefined => {
    if (!value) return
    let key = keys.get(value)
    if (key === undefined) keys.set(value, (key = ++count))
    if (!holds(key) && !now.includes(key)) {
      if (large(value)) copy(key, value)
      else post({ type: 'put', key, value })
    }
    now.push(key)
    return key
  }

  return {
    ready,
    /** Lets go of a channel and of what it alone drew from. */
    release(channel: Channel) {
      const before = held[channel]
      held[channel] = []
      for (const key of before) {
        if (!holds(key)) post({ type: 'drop', key })
      }
      post({ type: 'dispose', channel })
    },
    ask(channel: Channel, photo: Photo, recipe: Picturable, options: DrawOptions, tally: boolean, timed?: (ms: number) => void): Promise<ImageBitmap | Uint32Array> {
      const now: number[] = []
      const sent: SentPhoto = {
        image: send(photo.image, now)!,
        mask: send(photo.mask, now),
        faces: send(photo.faces, now),
        picture: send(photo.picture, now),
        crop: photo.crop,
        turn: photo.turn,
        ...(photo.pictures && { pictures: Object.fromEntries(Object.entries(photo.pictures).map(([name, each]) => [name, send(each, now)!])) }),
      }
      const before = held[channel]
      held[channel] = now
      for (const key of before) {
        if (!holds(key)) post({ type: 'drop', key })
      }
      const id = ++count
      return new Promise((resolve, reject) => {
        waiting.set(id, { resolve, reject, timed })
        post({ type: 'draw', id, channel, photo: sent, recipe, options, count: tally })
      })
    },
  }
}

export interface Drawer {
  /** Where the loss of the graphics context between two renderings is told. */
  readonly context: { canvas: EventTarget }
  /** `timed` is told what the drawing took, only where it can be measured. */
  draw(photo: Photo, recipe: Picturable, options: DrawOptions, timed?: (ms: number) => void): Promise<Picture>
  /** How many pixels of the picture have each brightness. Counted in the worker alone, so not without one. */
  count(photo: Photo, recipe: AnyRecipe, options: DrawOptions): Promise<Uint32Array | undefined>
  dispose(): void
}

/** The worker, started when first asked for. None where the browser will not have one. */
function workerOf(): ReturnType<typeof start> | undefined {
  if (unavailable) return
  try {
    return (running ??= start())
  } catch (error) {
    console.warn('The drawing worker could not be started', error)
    unavailable = true
  }
}

export function createDrawer(channel: Channel): Drawer {
  let local: ReturnType<typeof createRenderer> | undefined
  const inPage = () => (local ??= createRenderer(registry))
  /** How often this was disposed of, after which what was still to be asked for is not wanted. */
  let disposals = 0
  return {
    get context() {
      return unavailable ? inPage().context : { canvas: losses[channel] }
    },
    async draw(photo, recipe, { edge, ...options }, timed) {
      const worker = workerOf()
      if (worker && (await worker.ready)) return worker.ask(channel, photo, recipe, { ...options, ...(edge && { edge }) }, false, timed) as Promise<ImageBitmap>
      const { image } = await inPage().render(photo, recipe, options)
      return edge ? shrink(image, edge) : image
    },
    async count(photo, recipe, options) {
      const asked = disposals
      const worker = workerOf()
      // Sent after it was given up, the request would leave a renderer and the photo behind.
      if (worker && (await worker.ready) && asked === disposals) return worker.ask(channel, photo, recipe, options, true) as Promise<Uint32Array>
    },
    dispose() {
      disposals++
      local?.dispose()
      local = undefined
      running?.release(channel)
    },
  }
}
