import type { Quarter } from '../portrait/blazeface'
import type { ModelDescription } from './store'
import type { Backend, FaceRequest, FaceResult, Reply, Request, Result } from './worker'

export type { Backend } from './worker'

/** A model file and where it can run. */
export interface Loadable {
  key: string
  /** Tried in this order. */
  backends: readonly Backend[]
  bytes(signal: AbortSignal): Promise<ArrayBuffer>
}

export interface Model extends Loadable, Omit<ModelDescription, 'id' | 'label'>, Pick<Request, 'keepsAspect' | 'matte'> {}

type Session = Pick<Request, 'key' | 'model' | 'backend'>

let worker: Worker | undefined
let held: string | undefined
let queue: Promise<unknown> = Promise.resolve()

/** Ends the worker, which is the only way to stop a model that is running. */
function stop() {
  worker?.terminate()
  worker = undefined
  held = undefined
}

function send<T>(request: Request | FaceRequest, signal: AbortSignal): Promise<T> {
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
      else settle(() => resolve(data as T))
    }
    current.postMessage(request, request.model ? [request.model] : [])
  })
}

async function infer<T>(model: Loadable, request: (session: Session) => Request | FaceRequest, signal: AbortSignal) {
  let failure: unknown = new Error('This device cannot run the model.')
  // A loaded model has already shown which backend works.
  const loaded = model.backends.find((backend) => held === `${backend}:${model.key}`)
  for (const backend of loaded ? new Set([loaded, ...model.backends]) : model.backends) {
    signal.throwIfAborted()
    const key = `${backend}:${model.key}`
    const bytes = held === key ? undefined : await model.bytes(signal)
    signal.throwIfAborted()
    try {
      const result = await send<T>(request({ key, model: bytes, backend }), signal)
      held = key
      return { ...result, backend }
    } catch (error) {
      signal.throwIfAborted()
      failure = error
    }
  }
  throw failure
}

/** One run after another. An aborted run rejects at once. */
function schedule<T>(run: () => Promise<T>, signal: AbortSignal): Promise<T> {
  const result = queue.then(run)
  queue = result.catch(() => {})
  return new Promise((resolve, reject) => {
    signal.throwIfAborted()
    const abort = () => reject(signal.reason)
    signal.addEventListener('abort', abort, { once: true })
    result.then(resolve, reject).finally(() => signal.removeEventListener('abort', abort))
  })
}

/** Runs a cutout model on the photo. */
export function runModel(model: Model, image: ImageData, signal: AbortSignal): Promise<Result & { backend: Backend }> {
  const { inputSize, keepsAspect, matte, output, mean, std } = model
  const request = (session: Session): Request => ({ ...session, inputSize, keepsAspect, matte, output, mean, std, image })
  return schedule(() => infer<Result>(model, request, signal), signal)
}

export function runFaceDetector(model: Loadable, image: ImageData, signal: AbortSignal, quarter: Quarter = 0): Promise<FaceResult> {
  return schedule(() => infer<FaceResult>(model, (session) => ({ ...session, task: 'faces', image, quarter }), signal), signal)
}
