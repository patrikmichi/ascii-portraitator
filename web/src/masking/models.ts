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

/** MODNet in half precision, served by the app so that a cutout needs no other server. */
export const modnetFile: ModelFile = {
  url: `${import.meta.env.BASE_URL}models/modnet-fp16-fa2fa546.onnx`,
  size: 12_984_781,
  sha256: '25f165da9bfd30830a575f1f0490f1acd995975cb349bc02f3d79332e1fe5cf6',
}

/** The built-in cutout, trained on portraits. */
export function modnetProvider(onProgress?: Progress): ModelProvider {
  return modelProvider(
    'modnet',
    'Portrait',
    async () => true,
    async () => ({
      key: modnetFile.url,
      inputSize: 512,
      keepsAspect: true,
      matte: true,
      mean: [0.5, 0.5, 0.5],
      std: [0.5, 0.5, 0.5],
      backends: await anyBackend(),
      bytes: (signal) => loadModelFile(modnetFile, signal, onProgress),
    }),
  )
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

/**
 * Stores a model the user chose, after it has produced a mask from a blank image. Without an
 * `output` in the settings, the returned description has one only if that run shows it.
 */
export async function addUserModel(
  file: Blob,
  settings: Omit<ModelDescription, 'id'>,
  signal: AbortSignal,
): Promise<ModelDescription> {
  const description = { ...settings, id: crypto.randomUUID() }
  const { logits } = await runModel(
    { ...description, key: `new:${description.id}`, backends: await anyBackend(), bytes: () => file.arrayBuffer() },
    new ImageData(8, 8),
    signal,
  )
  const added: ModelDescription = { ...description, output: settings.output ?? (logits ? 'logits' : undefined) }
  const bytes = await file.arrayBuffer()
  signal.throwIfAborted()
  await saveUserModel(added, bytes)
  return added
}
