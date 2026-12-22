import { beforeEach, describe, expect, it, vi } from 'vitest'
import { FakeWorker } from './fake-worker'

const stored: Response[] = []
const signal = () => new AbortController().signal
const settings = { label: 'Mine', inputSize: 8, mean: [0, 0, 0], std: [1, 1, 1] } as const
const posted = (count: number) => vi.waitFor(() => expect(FakeWorker.all[0]?.requests.length).toBe(count))

describe('adding a user model', () => {
  let addUserModel: typeof import('../../src/masking/models').addUserModel

  beforeEach(async () => {
    FakeWorker.all = []
    stored.length = 0
    vi.stubGlobal('Worker', FakeWorker)
    vi.stubGlobal('ImageData', class {})
    vi.stubGlobal('caches', { open: async () => ({ put: async (_: string, entry: Response) => void stored.push(entry) }) })
    vi.resetModules()
    addUserModel = (await import('../../src/masking/models')).addUserModel
  })

  async function add(logits: boolean, output?: 'opacity' | 'logits', run = 1) {
    const added = addUserModel(new Blob(['model']), { ...settings, output }, signal())
    await posted(run)
    FakeWorker.all[0]!.answer(0, logits)
    return added
  }

  it.each([
    // Logits of a blank image can also lie within 0 and 1.
    [false, undefined],
    [true, 'logits'],
  ])('says what the output is only when the trial run shows it (logits: %o)', async (logits, output) => {
    expect((await add(logits)).output).toBe(output)
    expect(stored).toHaveLength(1)
  })

  it('stores nothing when cancelled while the file is read again', async () => {
    const cancel = new AbortController()
    let reads = 0
    const file = new Blob(['model'])
    file.arrayBuffer = async () => {
      if (++reads === 2) cancel.abort()
      return new ArrayBuffer(5)
    }
    const added = addUserModel(file, settings, cancel.signal)
    const rejected = expect(added).rejects.toThrow('abort')
    await posted(1)
    FakeWorker.all[0]!.answer(0)
    await rejected
    expect(stored).toHaveLength(0)
  })

  it('takes what the caller says instead', async () => {
    expect((await add(true, 'opacity')).output).toBe('opacity')
    expect((await add(false, 'logits', 2)).output).toBe('logits')
  })
})
