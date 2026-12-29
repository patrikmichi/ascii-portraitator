/** The page's side of the worker that paints brush strokes. */
import type { Mask } from '../../masking/types'
import type { Stroke } from './mask'
import type { PaintJob } from './paint.worker'

export type Brushable = { mask: Mask; empty: boolean }

interface Request {
  over: Brushable
  strokes: readonly Stroke[]
  resolve(mask: Mask): void
  reject(reason: unknown): void
}

let worker: Worker | undefined
/** The mask the worker paints over. */
let held: Mask | undefined
/** The request the worker is on, and those after it: it is given one at a time. */
let running: Request | undefined
const waiting: Request[] = []
let releasing = false

function end() {
  worker?.terminate()
  worker = held = undefined
}

function answer(settle: (request: Request) => void) {
  const done = running
  running = undefined
  if (done) settle(done)
  next()
}

function start(): Worker {
  const started = new Worker(new URL('./paint.worker.ts', import.meta.url), { type: 'module' })
  started.onmessage = ({ data }: MessageEvent<Mask>) => answer((request) => request.resolve(data))
  started.onerror = (event) => {
    end()
    answer((request) => request.reject(new Error(event.message || 'The brush worker stopped.')))
  }
  return started
}

function next() {
  if (running) return
  running = waiting.shift()
  if (!running) {
    if (releasing) end()
    return
  }
  const { over, strokes } = running
  const { width, height, data } = over.mask
  try {
    worker ??= start()
    const job: PaintJob = { strokes, ...(held !== over.mask && { base: { width, height, data: over.empty ? undefined : data } }) }
    worker.postMessage(job)
    held = over.mask
  } catch (error) {
    answer((request) => request.reject(error))
  }
}

/**
 * The mask of a result with the strokes painted over it, or over a full one where no subject was
 * found. With a `signal` it is a preview, which is not painted if it is called off while it waits.
 */
export function paintOver(over: Brushable, strokes: readonly Stroke[], signal?: AbortSignal): Promise<Mask> {
  return new Promise((resolve, reject) => {
    const request = { over, strokes, resolve, reject }
    if (signal) {
      releasing = false
      signal.addEventListener('abort', () => {
        const at = waiting.indexOf(request)
        if (at < 0) return
        waiting.splice(at, 1)
        reject(signal.reason)
      })
    }
    waiting.push(request)
    next()
  })
}

/** Gives up the worker and the two masks it holds, once it owes no answer. */
export function releaseBrush() {
  releasing = true
  if (!running && !waiting.length) end()
}
