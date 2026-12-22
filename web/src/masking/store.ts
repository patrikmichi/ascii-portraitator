/** Downloaded and user-supplied models, kept in the browser. */

export const cacheName = 'portraitator-models'

/** The part of the Cache API the store uses. */
export interface ModelCache {
  match(key: string): Promise<Response | undefined>
  put(key: string, response: Response): Promise<void>
  delete(key: string): Promise<boolean>
  keys(): Promise<readonly Request[]>
}

/** Rejects, rather than throws, in a browser without the Cache API. */
export const openCache = async (): Promise<ModelCache> => caches.open(cacheName)

export interface ModelFile {
  /** Names the revision, so another revision is another cache entry. */
  url: string
  size: number
  sha256: string
}

export type Progress = (received: number, total: number) => void

export async function sha256(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', bytes)
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('')
}

/**
 * The bytes of a model file, from the cache or downloaded. Only a complete file with the
 * expected hash is stored, so a cancelled or failed download leaves nothing behind.
 */
export async function loadModelFile(
  { url, size, sha256: expected }: ModelFile,
  signal: AbortSignal,
  onProgress?: Progress,
  cache?: ModelCache,
): Promise<ArrayBuffer> {
  // A store that is denied or broken only means downloading.
  const miss = () => undefined
  const store = cache ?? (await openCache().catch(miss))
  const hit = await store?.match(url).then((entry) => entry?.arrayBuffer()).catch(miss)
  if (hit) return hit
  signal.throwIfAborted()
  const response = await fetch(url, { signal })
  if (!response.ok || !response.body) throw new Error(`The model could not be downloaded (status ${response.status}).`)
  const bytes = new Uint8Array(size)
  let received = 0
  const reader = response.body.getReader()
  for (;;) {
    const { done, value } = await reader.read()
    signal.throwIfAborted()
    if (done) break
    if (received + value.length > size) {
      await reader.cancel()
      throw new Error('The downloaded model is larger than expected.')
    }
    bytes.set(value, received)
    received += value.length
    onProgress?.(received, size)
  }
  if (received !== size) throw new Error('The model download ended early.')
  if ((await sha256(bytes)) !== expected) throw new Error('The downloaded model does not match its checksum.')
  signal.throwIfAborted()
  // A full or unavailable store only means downloading again next time.
  await store?.put(url, new Response(bytes)).catch(miss)
  return bytes.buffer
}

/** Whether a model returns the opacity itself or what still has to go through a sigmoid. */
export type Output = 'opacity' | 'logits'

export interface ModelDescription {
  id: string
  label: string
  /** The model takes a square image of this many pixels. */
  inputSize: number
  /** Subtracted from and divided into each color channel, scaled to 0..1. */
  mean: readonly [number, number, number]
  std: readonly [number, number, number]
  /** Told by the values of each mask when not given. */
  output?: Output
}

const userPath = '/user-models/'
const header = 'x-model'

export async function listUserModels(cache?: ModelCache): Promise<ModelDescription[]> {
  const store = cache ?? (await openCache())
  const models: ModelDescription[] = []
  for (const request of await store.keys()) {
    if (!new URL(request.url).pathname.startsWith(userPath)) continue
    const entry = await store.match(request.url)
    const description = entry?.headers.get(header)
    if (description) models.push(JSON.parse(decodeURIComponent(description)) as ModelDescription)
  }
  return models
}

export async function saveUserModel(model: ModelDescription, bytes: ArrayBuffer, cache?: ModelCache): Promise<void> {
  const store = cache ?? (await openCache())
  const headers = { [header]: encodeURIComponent(JSON.stringify(model)) }
  await store.put(userPath + model.id, new Response(bytes, { headers }))
}

export async function loadUserModel(id: string, cache?: ModelCache): Promise<ArrayBuffer> {
  const store = cache ?? (await openCache())
  const entry = await store.match(userPath + id)
  if (!entry) throw new Error('This model is no longer stored in the browser.')
  return entry.arrayBuffer()
}

export async function removeUserModel(id: string, cache?: ModelCache): Promise<void> {
  const store = cache ?? (await openCache())
  await store.delete(userPath + id)
}
