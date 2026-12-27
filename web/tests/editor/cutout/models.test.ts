import { afterEach, expect, it, vi } from 'vitest'
import { servedLocally } from '../../../src/editor/cutout/models'

afterEach(() => vi.unstubAllGlobals())

it('takes a token that cannot be read for none', () => {
  vi.stubGlobal('sessionStorage', {
    getItem: () => {
      throw new DOMException('The operation is insecure.', 'SecurityError')
    },
  })
  expect(servedLocally()).toBe(false)
  vi.stubGlobal('sessionStorage', { getItem: () => 'token' })
  expect(servedLocally()).toBe(true)
})
