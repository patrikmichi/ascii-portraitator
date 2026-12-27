import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Recipe, Renderer } from '../../src/engine'
import { encodePicture, flatten, renderPicture, writesType } from '../../src/export'

/** A canvas that writes the given types, and answers any other with PNG as browsers do. */
function canvasWriting(...types: string[]) {
  vi.stubGlobal(
    'ImageData',
    class {
      constructor(
        readonly data: Uint8ClampedArray,
        readonly width: number,
        readonly height: number,
      ) {}
    },
  )
  vi.stubGlobal(
    'OffscreenCanvas',
    class {
      getContext = () => ({
        // As in a browser, which takes no other object for its pixels.
        putImageData: (pixels: unknown) => {
          if (!(pixels instanceof ImageData)) throw new TypeError('parameter 1 is not of type ImageData.')
        },
      })
      convertToBlob = async ({ type }: { type: string }) => new Blob([], { type: types.includes(type) ? type : 'image/png' })
    },
  )
}

const pixel = () => ({ width: 1, height: 1, data: new Uint8ClampedArray([200, 100, 0, 51]) })

afterEach(() => vi.unstubAllGlobals())

describe('pictures', () => {
  it('fill what is transparent with the color behind', () => {
    const data = new Uint8ClampedArray([200, 100, 0, 51, 10, 20, 30, 255, 9, 9, 9, 0])
    flatten(data, [0, 0, 250])
    expect([...data]).toEqual([40, 20, 200, 255, 10, 20, 30, 255, 0, 0, 250, 255])
  })

  it('are refused in a type the browser does not write, not written as another', async () => {
    canvasWriting('image/jpeg')
    expect((await encodePicture(pixel(), 'jpg')).type).toBe('image/jpeg')
    await expect(encodePicture(pixel(), 'webp')).rejects.toThrow('cannot write WEBP')
    expect(await writesType('image/webp')).toBe(false)
    expect(await writesType('image/jpeg')).toBe(true)
  })

  it('keep transparency in PNG and WebP, and lose it to the background color in JPG', async () => {
    const recipe = { backdrop: 'palette', color: { background: '#0000FA' } } as Recipe
    const asked: string[] = []
    const renderer = {
      parse: (input: Recipe) => input,
      render: async (_: unknown, look: Recipe) => {
        asked.push(look.backdrop)
        return { image: pixel() }
      },
    } as unknown as Renderer
    const photo = { image: { width: 10, height: 10, data: new Uint8ClampedArray() } }
    const drawn = (format: 'png' | 'jpg' | 'webp') =>
      renderPicture(renderer, photo, recipe, { size: '2k', format, transparent: true })

    expect((await drawn('png')).data[3]).toBe(51)
    expect((await drawn('webp')).data[3]).toBe(51)
    expect([...(await drawn('jpg')).data]).toEqual([40, 20, 200, 255])
    expect(asked).toEqual(['transparent', 'transparent', 'palette'])
  })
})
