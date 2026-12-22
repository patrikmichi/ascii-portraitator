import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { MaskProvider } from '../../src/masking/types'
import { FakeWorker } from './fake-worker'

const image = { width: 1, height: 1, data: new Uint8ClampedArray(4) } as ImageData
const reply = new Blob(['mask'])

type Masking = typeof import('../../src/masking')

describe('mask work that needs no model', () => {
  let masking: Masking

  beforeEach(async () => {
    FakeWorker.all = []
    vi.stubGlobal('Worker', FakeWorker)
    vi.stubGlobal('sessionStorage', { getItem: () => null })
    vi.stubGlobal('ImageData', class {})
    vi.stubGlobal(
      'OffscreenCanvas',
      class {
        getContext = () => ({ putImageData() {} })
        convertToBlob = async () => new Blob(['photo'])
      },
    )
    vi.stubGlobal('fetch', async () => new Response(reply))
    vi.resetModules()
    masking = await import('../../src/masking')
  })

  const providers: [string, () => MaskProvider, object][] = [
    ['screen color', () => masking.screenProvider({ tolerance: 9 }), { kind: 'screen', options: { tolerance: 9 } }],
    ['an imported mask', () => masking.importedProvider(reply), { kind: 'import', size: { width: 1, height: 1 } }],
    ['a fal.ai result', () => masking.falProvider('custom/model', 'mask'), { kind: 'finish' }],
  ]

  const posted = () => vi.waitFor(() => expect(FakeWorker.all[0]?.requests).toHaveLength(1))

  it.each(providers)('runs off the page thread for %s', async (_, provider, job) => {
    const mask = provider().mask(image, new AbortController().signal)
    await posted()
    expect(FakeWorker.all[0]!.requests[0]).toMatchObject(job)
    FakeWorker.all[0]!.answer(7)
    expect((await mask).data[0]).toBe(7)
    expect(FakeWorker.all[0]!.terminated).toBe(true)
  })

  it.each(providers)('can be cancelled while it runs, for %s', async (_, provider) => {
    const cancel = new AbortController()
    const mask = provider().mask(image, cancel.signal)
    const rejected = expect(mask).rejects.toThrow('abort')
    await posted()
    cancel.abort()
    await rejected
    expect(FakeWorker.all[0]!.terminated).toBe(true)
  })

  it('does not copy the photo to read an imported mask', async () => {
    void masking.importedProvider(reply).mask(image, new AbortController().signal)
    await posted()
    expect(FakeWorker.all[0]!.requests[0]).not.toHaveProperty('image')
  })

  it('reports why it failed', async () => {
    const mask = masking.screenProvider().mask(image, new AbortController().signal)
    const rejected = expect(mask).rejects.toThrow('not a flat screen')
    await posted()
    FakeWorker.all[0]!.fail('This background is not a flat screen.')
    await rejected
  })
})
