import type { ModelDescription } from './store'
import type { Backend, Reply, Request, Result } from './worker'

export type { Backend } from './worker'

export interface Model extends Omit<ModelDescription, 'id' | 'label'>, Pick<Request, 'keepsAspect' | 'matte'> {
  key: string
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

function send(request: Request, signal: AbortSignal): Promise<Result> {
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
      else settle(() => resolve(data))
    }
    current.postMessage(request, request.model ? [request.model] : [])
  })
}

async function infer(model: Model, image: ImageData, signal: AbortSignal) {
  let failure: unknown = new Error('This device cannot run the model.')
  // A loaded model has already shown which backend works.
  const loaded = model.backends.find((backend) => held === `${backend}:${model.key}`)
  for (const backend of loaded ? new Set([loaded, ...model.backends]) : model.backends) {
    signal.throwIfAborted()
    const key = `${backend}:${model.key}`
    const bytes = held === key ? undefined : await model.bytes(signal)
    signal.throwIfAborted()
    const { inputSize, keepsAspect, matte, output, mean, std } = model
    try {
      const request = { key, model: bytes, backend, inputSize, keepsAspect, matte, output, mean, std, image }
      const result = await send(request, signal)
      held = key
      return { ...result, backend }
    } catch (error) {
      signal.throwIfAborted()
      failure = error
    }
  }
  throw failure
}

/** Runs a model on the photo, one run after another. An aborted run rejects at once. */
export function runModel(model: Model, image: ImageData, signal: AbortSignal): Promise<Result & { backend: Backend }> {
  const result = queue.then(() => infer(model, image, signal))
  queue = result.catch(() => {})
  return new Promise((resolve, reject) => {
    signal.throwIfAborted()
    const abort = () => reject(signal.reason)
    signal.addEventListener('abort', abort, { once: true })
    result.then(resolve, reject).finally(() => signal.removeEventListener('abort', abort))
  })
}
