/**
 * Draws for the screen in a worker, so that the page stays free for the pointer. Where a worker
 * cannot have WebGL2, the page draws.
 */
import { createRenderer, RecipeError, type Photo, type Recipe, type RenderOptions } from '../engine'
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
  crop?: Photo['crop']
}

export type Message =
  | { type: 'put'; key: number; value: unknown }
  | { type: 'drop'; key: number }
  | { type: 'dispose'; channel: Channel }
  | { type: 'draw'; id: number; channel: Channel; photo: SentPhoto; recipe: Recipe; options: DrawOptions; count: boolean }

export type Reply =
  | { type: 'ready'; supported: boolean }
  | { type: 'drawn'; id: number; picture: ImageBitmap }
  | { type: 'counted'; id: number; counts: Uint32Array }
  | { type: 'failed'; id: number; message: string; field?: string }
  | { type: 'lost'; channel: Channel }

interface Waiting {
  /** A picture, or the counts of its brightnesses when those were asked for. */
  resolve(answer: ImageBitmap | Uint32Array): void
  reject(error: Error): void
}

/** Told when a channel's context is lost between two renderings. */
const losses: Record<Channel, EventTarget> = { preview: new EventTarget(), thumbnail: new EventTarget(), histogram: new EventTarget() }
let unavailable = typeof Worker === 'undefined'
let running: ReturnType<typeof start> | undefined

function start() {
  const worker = new Worker(new URL('./render.worker.ts', import.meta.url), { type: 'module' })
  const post = (message: Message) => worker.postMessage(message)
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
    if (data.type === 'drawn') return asked?.resolve(data.picture)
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
    if (!holds(key) && !now.includes(key)) post({ type: 'put', key, value })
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
    ask(channel: Channel, photo: Photo, recipe: Recipe, options: DrawOptions, tally: boolean): Promise<ImageBitmap | Uint32Array> {
      const now: number[] = []
      const sent: SentPhoto = {
        image: send(photo.image, now)!,
        mask: send(photo.mask, now),
        faces: send(photo.faces, now),
        crop: photo.crop,
      }
      const before = held[channel]
      held[channel] = now
      for (const key of before) {
        if (!holds(key)) post({ type: 'drop', key })
      }
      const id = ++count
      return new Promise((resolve, reject) => {
        waiting.set(id, { resolve, reject })
        post({ type: 'draw', id, channel, photo: sent, recipe, options, count: tally })
      })
    },
  }
}

export interface Drawer {
  /** Where the loss of the graphics context between two renderings is told. */
  readonly context: { canvas: EventTarget }
  draw(photo: Photo, recipe: Recipe, options: DrawOptions): Promise<Picture>
  /** How many pixels of the picture have each brightness. Counted in the worker alone, so not without one. */
  count(photo: Photo, recipe: Recipe, options: DrawOptions): Promise<Uint32Array | undefined>
  dispose(): void
}

export function createDrawer(channel: Channel): Drawer {
  let local: ReturnType<typeof createRenderer> | undefined
  const inPage = () => (local ??= createRenderer(registry))
  return {
    get context() {
      return unavailable ? inPage().context : { canvas: losses[channel] }
    },
    async draw(photo, recipe, { edge, ...options }) {
      if (!unavailable) {
        const worker = (running ??= start())
        if (await worker.ready) return worker.ask(channel, photo, recipe, { ...options, ...(edge && { edge }) }, false) as Promise<ImageBitmap>
      }
      const { image } = await inPage().render(photo, recipe, options)
      return edge ? shrink(image, edge) : image
    },
    async count(photo, recipe, options) {
      if (unavailable) return
      const worker = (running ??= start())
      if (await worker.ready) return worker.ask(channel, photo, recipe, options, true) as Promise<Uint32Array>
    },
    dispose() {
      local?.dispose()
      local = undefined
      running?.release(channel)
    },
  }
}
