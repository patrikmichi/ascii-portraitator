import { expect, it, vi } from 'vitest'
import { createRegistry, createRenderer, parseRecipe, toneStyle } from '../../src/engine'
import type * as Stores from '../../src/engine/store'
import { portrait } from '../fixtures/portrait'

const stores = vi.hoisted(() => [] as Stores.Store[])

vi.mock('../../src/engine/store', async (original) => {
  const { createStore } = await original<typeof Stores>()
  return {
    createStore: (budget: number) => {
      const store = createStore(budget)
      stores.push(store)
      return store
    },
  }
})
// Cells need no drawing, so a context that only takes textures and a font that has everything do.
vi.mock('../../src/engine/gpu', () => ({
  createGpu: () => ({
    gl: { isContextLost: () => false },
    maxTexture: 8192,
    texture: () => ({}),
    release: () => {},
  }),
}))
vi.mock('../../src/engine/font', async (original) => ({
  ...(await original<object>()),
  loadFont: async () => ({ has: () => true }),
}))

it('keeps nothing for a frame once another has replaced it', async () => {
  const registry = createRegistry([toneStyle])
  const recipe = parseRecipe({ version: 1, style: { id: 'tone', params: { mark: 'block' } } }, registry)
  const renderer = createRenderer(registry)
  const photo = portrait(120, 150)
  await renderer.cells(photo, recipe)
  const one = stores[0]!.bytes
  expect(one).toBeGreaterThan(0)
  await renderer.cells({ ...photo, crop: { x: 1, y: 0, width: 119, height: 150 } }, recipe)
  await renderer.cells(portrait(120, 150), recipe)
  expect(stores[0]!.bytes).toBe(one)
})
