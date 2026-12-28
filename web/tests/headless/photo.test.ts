import { afterEach, expect, it, vi } from 'vitest'
import { fetchBlob, request } from '../../src/headless/photo'

afterEach(() => vi.unstubAllGlobals())

it('says which request to the program failed, and does not send it again', async () => {
  const fetched = vi.fn(() => Promise.reject(new TypeError('Failed to fetch')))
  vi.stubGlobal('fetch', fetched)
  await expect(fetchBlob('mask', 'http://127.0.0.1:6000/job/secret/mask')).rejects.toThrow(
    'the request to read the mask on port 6000 of this program failed (Failed to fetch)',
  )
  expect(fetched).toHaveBeenCalledTimes(1)
})

it('does not claim that a result never arrived, only that sending it failed', async () => {
  vi.stubGlobal('fetch', () => Promise.reject(new TypeError('Failed to fetch')))
  const sending = request('send portrait.png', 'http://127.0.0.1:50000/job/secret/result/portrait.png', { method: 'POST' })
  await expect(sending).rejects.toThrow(/^the request to send portrait\.png on port 50000 of this program failed \(Failed to fetch\)$/)
})
