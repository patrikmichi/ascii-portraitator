/** Runs one model at a time off the page's thread. */
import * as jspi from 'onnxruntime-web/jspi'
import jspiModule from 'onnxruntime-web/ort-wasm-simd-threaded.jspi.mjs?url'
import jspiBinary from 'onnxruntime-web/ort-wasm-simd-threaded.jspi.wasm?url'
import plainModule from 'onnxruntime-web/ort-wasm-simd-threaded.mjs?url'
import plainBinary from 'onnxruntime-web/ort-wasm-simd-threaded.wasm?url'
import * as plain from 'onnxruntime-web/wasm'
import { resample } from '../engine'
import { finishMask, matteSize } from './mask'
import type { Mask } from './types'

export type Backend = 'webgpu' | 'wasm'

export interface Request {
  /** Names the model, so that a loaded one is reused. */
  key: string
  /** Sent when the worker does not hold the model yet. */
  model?: ArrayBuffer
  backend: Backend
  inputSize: number
  /** The input has the photo's aspect, with `inputSize` as its short side, instead of being square. */
  keepsAspect?: boolean
  /** The output is a soft alpha matte, whose half-covered pixels are to be kept. */
  matte?: boolean
  mean: readonly [number, number, number]
  std: readonly [number, number, number]
  image: ImageData
}

export type Reply = { mask: Mask } | { error: string }

// Both are served by the app. WebGPU needs the JSPI build, which fits the file limit of static hosts.
const runtimes = {
  webgpu: { ort: jspi, wasmPaths: { mjs: jspiModule, wasm: jspiBinary } },
  wasm: { ort: plain, wasmPaths: { mjs: plainModule, wasm: plainBinary } },
}

let loaded: { key: string; session: plain.InferenceSession } | undefined

async function load({ key, model, backend }: Request): Promise<plain.InferenceSession> {
  if (loaded?.key === key) return loaded.session
  if (!model) throw new Error('The model was not sent to the worker.')
  const { ort, wasmPaths } = runtimes[backend]
  ort.env.wasm.wasmPaths = wasmPaths
  // Threads need shared memory, which only cross-origin isolated pages have.
  ort.env.wasm.numThreads = self.crossOriginIsolated ? 0 : 1
  await loaded?.session.release()
  loaded = undefined
  // In its default NHWC layout WebGPU returns wrong masks for some convolutional models without failing.
  const provider = backend === 'webgpu' ? { name: backend, preferredLayout: 'NCHW' as const } : backend
  const session = await ort.InferenceSession.create(new Uint8Array(model), { executionProviders: [provider] })
  loaded = { key, session }
  return session
}

const shapes = (values: readonly plain.InferenceSession.ValueMetadata[]) =>
  values.map((value) => (value.isTensor ? `[${value.shape.join(', ')}] ${value.type}` : value.name)).join(', ')

function unsuitable(session: plain.InferenceSession, found?: string): Error {
  const output = found ?? shapes(session.outputMetadata)
  return new Error(
    'The model must take one float32 image [1, 3, height, width] and return a one-channel mask. ' +
      `It has input ${shapes(session.inputMetadata)} and output ${output}.`,
  )
}

async function run(request: Request): Promise<Mask> {
  const session = await load(request)
  const { backend, image, inputSize, keepsAspect, matte, mean, std } = request
  const { width, height } = keepsAspect ? matteSize(image, inputSize) : { width: inputSize, height: inputSize }
  const { ort } = runtimes[backend]
  const [input, ...others] = session.inputMetadata
  const fits = (dimension: number | string | undefined, size: number) => typeof dimension === 'string' || dimension === size
  if (
    others.length ||
    !input?.isTensor ||
    input.type !== 'float32' ||
    input.shape.length !== 4 ||
    ![1, 3, height, width].every((size, i) => fits(input.shape[i], size))
  ) {
    throw unsuitable(session)
  }
  const pixels = resample(image, width, height).data
  const area = width * height
  const values = new Float32Array(3 * area)
  for (let channel = 0; channel < 3; channel++) {
    for (let i = 0; i < area; i++) {
      values[channel * area + i] = (pixels[i * 4 + channel]! / 255 - mean[channel]!) / std[channel]!
    }
  }
  const feeds = { [session.inputNames[0]!]: new ort.Tensor('float32', values, [1, 3, height, width]) }
  const outputs = await session.run(feeds)
  const output = outputs[session.outputNames[0]!]!
  const { dims, data } = output
  if (
    output.type !== 'float32' ||
    dims.length < 2 ||
    !dims.slice(0, -2).every((dimension) => dimension === 1) ||
    !(data instanceof Float32Array)
  ) {
    throw unsuitable(session, `[${dims.join(', ')}] ${output.type}`)
  }
  // Some models end in a sigmoid and some return logits.
  const logits = data.some((value) => value < 0 || value > 1)
  const bytes = new Uint8Array(data.length)
  for (let i = 0; i < data.length; i++) {
    bytes[i] = Math.round(255 * (logits ? 1 / (1 + Math.exp(-data[i]!)) : data[i]!))
  }
  return finishMask({ width: dims.at(-1)!, height: dims.at(-2)!, data: bytes }, image, matte)
}

self.onmessage = async ({ data }: MessageEvent<Request>) => {
  try {
    const mask = await run(data)
    self.postMessage({ mask } satisfies Reply, { transfer: [mask.data.buffer as ArrayBuffer] })
  } catch (error) {
    self.postMessage({ error: error instanceof Error ? error.message : String(error) } satisfies Reply)
  }
}
