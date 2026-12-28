import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Photo, Recipe } from '../../../src/engine'
import { produce } from '../../../src/editor/export/produce'

/** The backdrop each file was drawn with. */
const drawn: string[] = []

vi.mock('../../../src/engine', async (original) => ({
  ...(await original<object>()),
  createRenderer: () => ({
    parse: () => ({ color: { background: '#000000' } }),
    render: async (_: unknown, look: Recipe) => {
      drawn.push(look.backdrop)
      return { image: { width: 1, height: 1, data: new Uint8ClampedArray(4) } }
    },
    dispose: () => {},
  }),
}))

vi.mock('../../../src/export', async (original) => ({
  ...(await original<object>()),
  encodePicture: async () => new Blob(),
  toSvg: async (_: unknown, __: unknown, look: Recipe) => {
    drawn.push(look.backdrop)
    return { svg: '<svg/>' }
  },
}))

const photo = { image: { width: 10, height: 10, data: new Uint8ClampedArray(400) } } as unknown as Photo
const look = (backdrop: Recipe['backdrop']) => ({ backdrop }) as Recipe

async function backdrop(of: Recipe['backdrop'], format: 'png' | 'webp' | 'jpg' | 'svg', transparent: boolean, copy = false) {
  await produce(photo, look(of), { format, size: '2k', transparent }, new AbortController().signal, copy)
  return drawn.at(-1)
}

beforeEach(() => {
  drawn.length = 0
  vi.stubGlobal('requestAnimationFrame', (run: () => void) => run())
})

const files = [
  ['PNG', 'png', false],
  ['WebP', 'webp', false],
  ['Copy picture', 'png', true],
  ['SVG', 'svg', false],
] as const

describe.each(files)('the transparency switch for %s', (_, format, copy) => {
  it('off fills a transparent look with its background color', async () => {
    expect(await backdrop('transparent', format, false, copy)).toBe('palette')
  })

  it('on leaves the background out of any look', async () => {
    expect(await backdrop('transparent', format, true, copy)).toBe('transparent')
    expect(await backdrop('palette', format, true, copy)).toBe('transparent')
  })

  it('off leaves an opaque look as it is', async () => {
    for (const each of ['palette', 'original', 'blurred'] as const) expect(await backdrop(each, format, false, copy)).toBe(each)
  })
})

describe('a JPG, which holds no transparency', () => {
  it('is drawn as the look is, and filled with its background color', async () => {
    expect(await backdrop('transparent', 'jpg', false)).toBe('transparent')
    expect(await backdrop('palette', 'jpg', false)).toBe('palette')
  })
})
