import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  listUserModels,
  loadModelFile,
  loadUserModel,
  removeUserModel,
  saveUserModel,
  sha256,
  type ModelCache,
} from '../../src/masking/store'

function memoryCache(): ModelCache & { entries: Map<string, Response> } {
  const entries = new Map<string, Response>()
  const full = (key: string) => new URL(key, 'https://app.test').href
  return {
    entries,
    match: async (key) => entries.get(full(key))?.clone(),
    put: async (key, response) => void entries.set(full(key), response),
    delete: async (key) => entries.delete(full(key)),
    keys: async () => [...entries.keys()].map((url) => new Request(url)),
  }
}

const content = new Uint8Array([1, 2, 3, 4, 5, 6])
const file = async () => ({ url: 'https://models.test/r1/model.onnx', size: 6, sha256: await sha256(content) })

/** A response that delivers the chunks and then ends, fails or stays open. */
function respond(chunks: number[][], end: 'close' | 'hang' = 'close') {
  const fetch = vi.fn(async (_url: string, { signal }: RequestInit) => {
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        for (const chunk of chunks) controller.enqueue(new Uint8Array(chunk))
        if (end === 'close') controller.close()
        else signal!.addEventListener('abort', () => controller.error(signal!.reason))
      },
    })
    return new Response(body)
  })
  vi.stubGlobal('fetch', fetch)
  return fetch
}

afterEach(() => vi.unstubAllGlobals())

describe('model downloads', () => {
  const signal = new AbortController().signal

  it('reports progress, stores the verified file and downloads it once', async () => {
    const fetch = respond([[1, 2, 3], [4, 5, 6]])
    const cache = memoryCache()
    const progress: number[] = []
    const first = await loadModelFile(await file(), signal, (received) => progress.push(received), cache)
    const second = await loadModelFile(await file(), signal, undefined, cache)
    expect([new Uint8Array(first), new Uint8Array(second)]).toEqual([content, content])
    expect(progress).toEqual([3, 6])
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it.each([
    ['ends early', [[1, 2, 3]], 'ended early'],
    ['is too long', [[1, 2, 3], [4, 5, 6, 7]], 'larger than expected'],
    ['has other content', [[1, 2, 3], [4, 5, 7]], 'checksum'],
  ])('stores nothing when the file %s', async (_, chunks, error) => {
    respond(chunks)
    const cache = memoryCache()
    await expect(loadModelFile(await file(), signal, undefined, cache)).rejects.toThrow(error)
    expect(cache.entries.size).toBe(0)
  })

  it('stores nothing when cancelled half way', async () => {
    respond([[1, 2, 3]], 'hang')
    const cache = memoryCache()
    const cancel = new AbortController()
    const load = loadModelFile(await file(), cancel.signal, () => cancel.abort(), cache)
    await expect(load).rejects.toThrow('abort')
    expect(cache.entries.size).toBe(0)
  })

  const denied = async () => Promise.reject(new DOMException('denied', 'SecurityError'))
  const unreadable = new Response(new ReadableStream({ start: (c) => c.error(new Error('unreadable')) }))

  it.each([
    ['does not exist', () => vi.stubGlobal('caches', undefined), undefined],
    ['cannot be opened', () => vi.stubGlobal('caches', { open: denied }), undefined],
    ['cannot be searched', () => {}, { ...memoryCache(), match: denied, put: denied }],
    ['has an entry that cannot be read', () => {}, { ...memoryCache(), match: async () => unreadable }],
  ])('downloads and verifies the file when the store %s', async (_, arrange, cache) => {
    respond([[1, 2, 3], [4, 5, 6]])
    arrange()
    const bytes = await loadModelFile(await file(), signal, undefined, cache)
    expect(new Uint8Array(bytes)).toEqual(content)
  })

  it('stores nothing when the server refuses', async () => {
    vi.stubGlobal('fetch', async () => new Response('missing', { status: 404 }))
    const cache = memoryCache()
    await expect(loadModelFile(await file(), signal, undefined, cache)).rejects.toThrow('404')
    expect(cache.entries.size).toBe(0)
  })
})

describe('user models', () => {
  it('are listed with their settings until removed', async () => {
    const cache = memoryCache()
    const model = { id: 'a', label: 'Žena', inputSize: 8, mean: [0, 0, 0], std: [1, 1, 1] } as const
    await cache.put('https://models.test/r1/model.onnx', new Response('built in'))
    await saveUserModel(model, content.buffer, cache)
    expect(await listUserModels(cache)).toEqual([model])
    expect(new Uint8Array(await loadUserModel('a', cache))).toEqual(content)
    await removeUserModel('a', cache)
    expect(await listUserModels(cache)).toEqual([])
    await expect(loadUserModel('a', cache)).rejects.toThrow('no longer stored')
  })
})
