import type { ModelDescription } from './store'
import type { Mask } from './types'
import type { Backend, Reply, Request } from './worker'

export type { Backend } from './worker'

export interface Model extends Omit<ModelDescription, 'id' | 'label'> {
  key: string
  /** Nodes that WebGPU leaves to the CPU. */
  cpuNodes?: readonly string[]
  /** Tried in this order. */
  backends: readonly Backend[]
  bytes(signal: AbortSignal): Promise<ArrayBuffer>
}

let worker: Worker | undefined
let held: string | undefined
let queue: Promise<unknown> = Promise.resolve()

/** Ends the worker, which is the only way to stop a model that is running. */
function stop() {
  worker?.terminate()
  worker = undefined
  held = undefined
}

function send(request: Request, signal: AbortSignal): Promise<Mask> {
  const current = (worker ??= new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' }))
  return new Promise((resolve, reject) => {
    const settle = (finish: () => void) => {
      signal.removeEventListener('abort', abort)
      current.onmessage = current.onerror = null
      finish()
    }
    const fail = (reason: unknown) =>
      settle(() => {
        stop()
        reject(reason)
      })
    const abort = () => fail(signal.reason)
    signal.addEventListener('abort', abort)
    current.onerror = (event) => fail(new Error(event.message || 'The model worker stopped.'))
    current.onmessage = ({ data }: MessageEvent<Reply>) => {
      if ('error' in data) fail(new Error(data.error))
      else settle(() => resolve(data.mask))
    }
    current.postMessage(request, request.model ? [request.model] : [])
  })
}

async function infer(model: Model, image: ImageData, signal: AbortSignal) {
  let failure: unknown = new Error('This device cannot run the model.')
  for (const backend of model.backends) {
    signal.throwIfAborted()
    const key = `${backend}:${model.key}`
    const bytes = held === key ? undefined : await model.bytes(signal)
    signal.throwIfAborted()
    const { inputSize, mean, std, cpuNodes } = model
    try {
      const mask = await send({ key, model: bytes, backend, cpuNodes, inputSize, mean, std, image }, signal)
      held = key
      return { mask, backend }
    } catch (error) {
      signal.throwIfAborted()
      failure = error
    }
  }
  throw failure
}

/** Runs a model on the photo, one run after another. An aborted run rejects at once. */
export function runModel(model: Model, image: ImageData, signal: AbortSignal): Promise<{ mask: Mask; backend: Backend }> {
  const result = queue.then(() => infer(model, image, signal))
  queue = result.catch(() => {})
  return new Promise((resolve, reject) => {
    signal.throwIfAborted()
    const abort = () => reject(signal.reason)
    signal.addEventListener('abort', abort, { once: true })
    result.then(resolve, reject).finally(() => signal.removeEventListener('abort', abort))
  })
}
