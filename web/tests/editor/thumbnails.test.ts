import { afterEach, expect, it, vi } from 'vitest'
import type { EditorPhoto } from '../../src/editor/photo'
import { useThumbnail } from '../../src/editor/thumbnails'
import type { Recipe } from '../../src/engine'

// The hook's subscription and snapshot, driven without a page.
vi.mock('react', () => ({
  useCallback: (callback: unknown) => callback,
  useSyncExternalStore: (subscribe: unknown, snapshot: unknown) => ({ subscribe, snapshot }),
}))
vi.mock('../../src/effects', () => ({ registry: {} }))
vi.mock('../../src/engine', () => ({
  createRenderer: () => ({ render: async () => ({ image: { width: 1, height: 1 } }) }),
}))

afterEach(() => vi.unstubAllGlobals())

interface Store {
  subscribe(changed: () => void): () => void
  snapshot(): unknown
}

it('keeps one picture for each place, whatever colors it has had', async () => {
  vi.stubGlobal('window', {})
  vi.stubGlobal('ImageData', class {})
  vi.stubGlobal(
    'OffscreenCanvas',
    class {
      canvas = this
      constructor(
        readonly width: number,
        readonly height: number,
      ) {}
      getContext() {
        return { canvas: this, putImageData() {}, drawImage() {}, getImageData: () => ({}) }
      }
    },
  )
  const photo = {} as EditorPhoto
  const picture = (colors: string) =>
    useThumbnail(photo, 'style:ascii', {} as Recipe, colors) as unknown as Store
  const draw = async (colors: string) => {
    const store = picture(colors)
    let unsubscribe = () => {}
    await new Promise<void>((changed) => (unsubscribe = store.subscribe(changed)))
    unsubscribe()
  }

  await draw('green')
  expect(picture('green').snapshot()).toBeDefined()
  await draw('amber')
  expect(picture('amber').snapshot()).toBeDefined()
  expect(picture('green').snapshot()).toBeUndefined()
})
