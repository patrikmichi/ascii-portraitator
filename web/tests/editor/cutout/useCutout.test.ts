import { expect, it } from 'vitest'
import { cutByItself } from '../../../src/editor/cutout/useCutout'

it('leaves a transparent photo to its own cutout unless a mask was saved with it', () => {
  const saved = { width: 1, height: 1, data: new Uint8Array([255]) }
  expect(cutByItself({ cutout: true })).toBe(true)
  expect(cutByItself({ cutout: true, saved })).toBe(false)
  expect(cutByItself({ cutout: false })).toBe(false)
  expect(cutByItself(undefined)).toBe(false)
})
