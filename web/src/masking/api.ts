/** Models and fal.ai through the local server, which only exists when the binary serves the app. */
import { resample } from '../engine'
import { finishMask } from './mask'
import { anyBackend, modelProvider } from './models'
import { decodeImage } from './providers'
import type { ModelDescription } from './store'
import type { MaskProvider } from './types'

/** The server puts its token in the served page, and every API call sends it back. */
export const tokenMeta = 'portraitator-token'
export const tokenHeader = 'X-Portraitator-Token'

async function call(path: string, init: RequestInit = {}): Promise<Response> {
  const token = document.querySelector<HTMLMetaElement>(`meta[name="${tokenMeta}"]`)?.content
  const response = await fetch(path, { ...init, headers: token ? { [tokenHeader]: token } : {} })
  if (response.ok) return response
  const body = (await response.json().catch(() => ({}))) as { error?: string }
  throw new Error(body.error ?? `The local server answered with status ${response.status}.`)
}

interface FolderModel extends ModelDescription {
  /** Changes when the file under this ID does. */
  revision?: string
}

function folderProvider(model: FolderModel): MaskProvider {
  return modelProvider(
    `folder:${model.id}`,
    model.label,
    async () => true,
    async () => ({
      ...model,
      key: `folder:${model.id}:${model.revision ?? ''}`,
      backends: await anyBackend(),
      bytes: async (signal) => (await call(`/api/models/${encodeURIComponent(model.id)}/file`, { signal })).arrayBuffer(),
    }),
  )
}

const uploadSide = 2048
const uploadLimit = 8 * 1024 * 1024

async function encodePhoto(image: ImageData): Promise<Blob> {
  const scale = Math.min(1, uploadSide / Math.max(image.width, image.height))
  const width = Math.max(1, Math.round(image.width * scale))
  const height = Math.max(1, Math.round(image.height * scale))
  const canvas = new OffscreenCanvas(width, height)
  canvas.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(resample(image, width, height).data), width, height), 0, 0)
  const png = await canvas.convertToBlob({ type: 'image/png' })
  return png.size <= uploadLimit ? png : canvas.convertToBlob({ type: 'image/jpeg', quality: 0.92 })
}

/** Sends the photo to fal.ai through the local server. `output` is what the endpoint returns. */
export function falProvider(endpoint: string, output: 'cutout' | 'mask', label = endpoint): MaskProvider {
  return {
    id: `fal:${endpoint}`,
    label,
    available: async () => true,
    async mask(image, signal) {
      const form = new FormData()
      form.set('image', await encodePhoto(image))
      form.set('endpoint', endpoint)
      form.set('output', output)
      signal.throwIfAborted()
      const response = await call('/api/fal/mask', { method: 'POST', body: form, signal })
      const gray = await decodeImage(await response.blob())
      signal.throwIfAborted()
      const data = new Uint8Array(gray.width * gray.height)
      for (let i = 0; i < data.length; i++) data[i] = gray.data[i * 4]!
      return finishMask({ width: gray.width, height: gray.height, data }, image)
    },
  }
}

const falProviders = () => [
  falProvider('fal-ai/birefnet/v2', 'mask', 'BiRefNet (fal.ai)'),
  falProvider('fal-ai/bria/background/remove', 'cutout', 'Bria (fal.ai)'),
  falProvider('fal-ai/imageutils/rembg', 'cutout', 'rembg (fal.ai)'),
]

export interface LocalApi {
  /** Whether fal.ai can be offered, including endpoints the user names. */
  fal: boolean
  providers: MaskProvider[]
  /** Why the models of the folder are missing from the providers. */
  folderError?: string
}

/** What the local server offers. On a static site there is none, and the result is empty. */
export async function localApi(): Promise<LocalApi> {
  let capabilities: { models?: unknown; fal?: unknown }
  try {
    capabilities = (await (await call('/api/capabilities')).json()) as typeof capabilities
  } catch {
    return { fal: false, providers: [] }
  }
  let models: FolderModel[] = []
  let folderError: string | undefined
  if (capabilities.models === true) {
    try {
      models = (await (await call('/api/models')).json()) as FolderModel[]
    } catch (error) {
      folderError = error instanceof Error ? error.message : String(error)
    }
  }
  const fal = capabilities.fal === true
  return { fal, providers: [...models.map(folderProvider), ...(fal ? falProviders() : [])], folderError }
}
