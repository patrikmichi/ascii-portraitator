import { webgpuAdapter } from './device'
import { runModel, type Backend, type Model } from './runner'
import {
  listUserModels,
  loadModelFile,
  loadUserModel,
  saveUserModel,
  type ModelDescription,
  type ModelFile,
  type Progress,
} from './store'
import type { MaskProvider } from './types'

export interface ModelProvider extends MaskProvider {
  /** What the last mask was computed on. */
  readonly backend: Backend | undefined
}

/** A provider that finds out how to run its model each time it is asked for a mask. */
export function modelProvider(
  id: string,
  label: string,
  available: () => Promise<boolean>,
  model: () => Promise<Model>,
): ModelProvider {
  let backend: Backend | undefined
  return {
    id,
    label,
    available,
    get backend() {
      return backend
    },
    async mask(image, signal) {
      const result = await runModel(await model(), image, signal)
      backend = result.backend
      return result.mask
    },
  }
}

const host = 'https://huggingface.co/onnx-community/BiRefNet_lite-ONNX/resolve/de15b22ba131738a16dff04aab8bdf8dc32e3ac1/onnx'

/** BiRefNet lite in the two precisions published for it. */
export const qualityFiles = {
  half: {
    url: `${host}/model_fp16.onnx`,
    size: 114_538_221,
    sha256: 'd39b897ceb16ae654c1731f3dba0cf9b368d9cae74b5a57459b455cc8bfec402',
  },
  full: {
    url: `${host}/model.onnx`,
    size: 224_005_088,
    sha256: '5600024376f572a557870a5eb0afb1e5961636bef4e1e22132025467d0f03333',
  },
} satisfies Record<string, ModelFile>

// These take or give more tensors at once than a WebGPU shader can bind.
const qualityCpuNodes = [
  ...Array.from({ length: 50 }, (_, i) => (i ? `/decoder/Split_${i}` : '/decoder/Split')),
  ...['', '_7', '_14', '_21'].map((suffix) => `/decoder/Concat${suffix}`),
]

async function qualityFile(): Promise<ModelFile> {
  const adapter = await webgpuAdapter()
  return adapter?.features.has('shader-f16') ? qualityFiles.half : qualityFiles.full
}

export interface QualityProvider extends ModelProvider {
  /** Bytes this device downloads, once. */
  size(): Promise<number>
}

/**
 * The built-in high quality cutout. It needs WebGPU: at its input size the model takes more
 * memory than WebAssembly can address.
 */
export function qualityProvider(onProgress?: Progress): QualityProvider {
  const provider = modelProvider(
    'quality',
    'Quality',
    async () => (await webgpuAdapter()) !== undefined,
    async () => {
      const file = await qualityFile()
      return {
        key: file.url,
        inputSize: 1024,
        mean: [0.485, 0.456, 0.406],
        std: [0.229, 0.224, 0.225],
        backends: (await webgpuAdapter()) ? ['webgpu'] : [],
        cpuNodes: qualityCpuNodes,
        bytes: (signal) => loadModelFile(file, signal, onProgress),
      }
    },
  )
  return Object.defineProperty(provider, 'size', {
    value: async () => (await qualityFile()).size,
  }) as QualityProvider
}

/** WebGPU where the browser has it, and WebAssembly otherwise or when WebGPU fails. */
export async function anyBackend(): Promise<readonly Backend[]> {
  return (await webgpuAdapter()) ? ['webgpu', 'wasm'] : ['wasm']
}

export function userProvider(description: ModelDescription): ModelProvider {
  const { id, label } = description
  return modelProvider(
    `user:${id}`,
    label,
    async () => true,
    async () => ({
      ...description,
      key: `user:${id}`,
      backends: await anyBackend(),
      bytes: () => loadUserModel(id),
    }),
  )
}

export async function userProviders(): Promise<ModelProvider[]> {
  return (await listUserModels()).map(userProvider)
}

/** Stores a model the user chose, after it has produced a mask from a blank image. */
export async function addUserModel(
  file: Blob,
  settings: Omit<ModelDescription, 'id'>,
  signal: AbortSignal,
): Promise<ModelDescription> {
  const description = { ...settings, id: crypto.randomUUID() }
  await runModel(
    { ...description, key: `new:${description.id}`, backends: await anyBackend(), bytes: () => file.arrayBuffer() },
    new ImageData(8, 8),
    signal,
  )
  await saveUserModel(description, await file.arrayBuffer())
  return description
}
