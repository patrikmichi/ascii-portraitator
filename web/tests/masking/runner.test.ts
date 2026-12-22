import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Model } from '../../src/masking/runner'
import { FakeWorker } from './fake-worker'

const image = {} as ImageData
const bytes = vi.fn(async () => new ArrayBuffer(1))
const model: Model = { key: 'm', inputSize: 8, mean: [0, 0, 0], std: [1, 1, 1], backends: ['webgpu', 'wasm'], bytes }

const requests = (count: number) =>
  vi.waitFor(() => expect(FakeWorker.all.flatMap((worker) => worker.requests).length).toBe(count))

describe('model runs', () => {
  let runModel: typeof import('../../src/masking/runner').runModel

  beforeEach(async () => {
    FakeWorker.all = []
    bytes.mockClear()
    vi.stubGlobal('Worker', FakeWorker)
    vi.resetModules()
    runModel = (await import('../../src/masking/runner')).runModel
  })

  it('runs one at a time and keeps the loaded model', async () => {
    const signal = new AbortController().signal
    const first = runModel(model, image, signal)
    const second = runModel(model, image, signal)
    await requests(1)
    FakeWorker.all[0]!.answer(1)
    await requests(2)
    FakeWorker.all[0]!.answer(2)
    expect([(await first).mask.data[0], (await second).mask.data[0]]).toEqual([1, 2])
    expect(FakeWorker.all).toHaveLength(1)
    expect(bytes).toHaveBeenCalledTimes(1)
  })

  it('ends the worker when a run is aborted, and never delivers that run', async () => {
    const cancel = new AbortController()
    const first = runModel(model, image, cancel.signal)
    const second = runModel(model, image, new AbortController().signal)
    await requests(1)
    cancel.abort()
    await expect(first).rejects.toThrow('abort')
    expect(FakeWorker.all[0]!.terminated).toBe(true)
    await requests(2)
    FakeWorker.all[1]!.answer(2)
    expect((await second).mask.data[0]).toBe(2)
  })

  it('does not start a run that was aborted while waiting', async () => {
    const cancel = new AbortController()
    const first = runModel(model, image, new AbortController().signal)
    const second = runModel(model, image, cancel.signal)
    cancel.abort()
    await expect(second).rejects.toThrow('abort')
    await requests(1)
    FakeWorker.all[0]!.answer(1)
    await first
    expect(FakeWorker.all.flatMap((worker) => worker.requests)).toHaveLength(1)
  })

  it('keeps the backend that worked while the model is loaded', async () => {
    const signal = new AbortController().signal
    const first = runModel(model, image, signal)
    await requests(1)
    FakeWorker.all[0]!.fail('no adapter')
    await requests(2)
    FakeWorker.all[1]!.answer(1)
    await first
    const second = runModel(model, image, signal)
    await requests(3)
    expect(FakeWorker.all).toHaveLength(2)
    expect(FakeWorker.all[1]!.requests[1]).toMatchObject({ backend: 'wasm', model: undefined })
    FakeWorker.all[1]!.answer(2)
    expect((await second).backend).toBe('wasm')
    expect(bytes).toHaveBeenCalledTimes(2)
  })

  it('falls back to WebAssembly and reports the last failure when both fail', async () => {
    const run = runModel(model, image, new AbortController().signal)
    await requests(1)
    FakeWorker.all[0]!.fail('no adapter')
    await requests(2)
    expect((FakeWorker.all[1]!.requests[0] as { backend: string }).backend).toBe('wasm')
    FakeWorker.all[1]!.fail('out of memory')
    await expect(run).rejects.toThrow('out of memory')
  })
})
