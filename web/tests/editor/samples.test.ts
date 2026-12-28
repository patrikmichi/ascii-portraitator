import { afterEach, expect, it, vi } from 'vitest'
import { readSample, samples } from '../../src/editor/samples'

afterEach(() => vi.unstubAllGlobals())

it('brings the mask that ships with a sample, however early it is opened', async () => {
  const asked: string[] = []
  vi.stubGlobal('fetch', async (url: string) => {
    asked.push(url)
    return new Response(url)
  })
  const { signal } = new AbortController()
  const first = await readSample(samples[0], signal)
  expect(await first.mask?.text()).toContain('curls-mask.png')
  expect((await readSample(samples[1], signal)).mask).toBeUndefined()
  expect(asked).toHaveLength(3)
})
