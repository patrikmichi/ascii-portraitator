import { afterEach, expect, it, vi } from 'vitest'
import { fetchBlob } from '../../src/headless/photo'

afterEach(() => vi.unstubAllGlobals())

it('says which request to the program failed, and does not send it again', async () => {
  const fetched = vi.fn(() => Promise.reject(new TypeError('Failed to fetch')))
  vi.stubGlobal('fetch', fetched)
  await expect(fetchBlob('mask', 'http://127.0.0.1:6000/job/secret/mask')).rejects.toThrow(
    'cannot read the mask: the page did not reach this program on port 6000 (Failed to fetch)',
  )
  expect(fetched).toHaveBeenCalledTimes(1)
})
