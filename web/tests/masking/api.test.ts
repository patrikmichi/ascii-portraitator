import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Request } from '../../src/masking/worker'
import { FakeWorker } from './fake-worker'

const answers: Record<string, () => Response> = {}
const fetched: string[] = []
const listing = (model: object) => () =>
  Response.json([{ id: 'mine', label: 'Mine', inputSize: 8, mean: [0, 0, 0], std: [1, 1, 1], ...model }])

describe('the local API', () => {
  let localApi: typeof import('../../src/masking/api').localApi

  beforeEach(async () => {
    FakeWorker.all = []
    fetched.length = 0
    answers['/api/capabilities'] = () => Response.json({ models: true, fal: true })
    answers['/api/models'] = listing({})
    answers['/api/models/mine/file'] = () => new Response('model')
    vi.stubGlobal('Worker', FakeWorker)
    vi.stubGlobal('document', { querySelector: () => null })
    vi.stubGlobal('navigator', {})
    vi.stubGlobal('fetch', async (path: string) => {
      fetched.push(path)
      return answers[path]!()
    })
    vi.resetModules()
    localApi = (await import('../../src/masking/api')).localApi
  })

  const requests = () => FakeWorker.all.flatMap((worker) => worker.requests) as Request[]

  /** Runs the first folder model as listed now, and returns what the worker was asked. */
  async function run() {
    const [provider] = (await localApi()).providers
    const count = requests().length
    const mask = provider!.mask({} as ImageData, new AbortController().signal)
    await vi.waitFor(() => expect(requests()).toHaveLength(count + 1))
    FakeWorker.all.at(-1)!.answer(0)
    await mask
    return requests().at(-1)!
  }

  it('offers fal.ai and reports the error when the model folder cannot be listed', async () => {
    answers['/api/models'] = () => Response.json({ error: 'The model folder cannot be read.' }, { status: 500 })
    const api = await localApi()
    expect(api.fal).toBe(true)
    expect(api.providers.map((provider) => provider.id)).toContain('fal:fal-ai/birefnet/v2')
    expect(api.providers).toHaveLength(3)
    expect(api.folderError).toBe('The model folder cannot be read.')
  })

  it('loads a folder model again when it has another revision', async () => {
    answers['/api/models'] = listing({ revision: '1', output: 'logits' })
    const first = await run()
    expect(first.output).toBe('logits')
    expect((await run()).model).toBeUndefined()
    answers['/api/models'] = listing({ revision: '2' })
    const replaced = await run()
    expect(replaced.key).not.toBe(first.key)
    expect(replaced.model).toBeDefined()
  })
})
