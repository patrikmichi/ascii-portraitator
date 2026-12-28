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
    // What is read back from an adjustment is an opaque white frame.
    gl: {
      isContextLost: () => false,
      bindFramebuffer: () => {},
      readPixels: (...args: unknown[]) => (args[6] as Uint8Array).fill(255),
    },
    maxTexture: 8192,
    texture: () => ({}),
    target: () => ({ texture: {}, framebuffer: {} }),
    draw: () => {},
    check: () => {},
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

it('keeps nothing of a photo lit for another one', async () => {
  const exposure = { id: 'exposure', label: 'Exposure', type: 'number', default: 0, min: -2, max: 2 } as const
  const registry = createRegistry([
    { kind: 'adjust', id: 'exposure', label: 'Exposure', light: true, params: [exposure], passes: [{ shader: '' }] },
    toneStyle,
  ])
  const look = (adjust: object) =>
    parseRecipe({ version: 1, style: { id: 'tone', params: { mark: 'block' } }, adjust }, registry)
  const alone = createRenderer(registry)
  await alone.cells(portrait(120, 150), look({}))
  const one = stores.at(-1)!.bytes
  const renderer = createRenderer(registry)
  await renderer.cells(portrait(120, 150), look({ exposure: 1 }))
  await renderer.cells(portrait(120, 150), look({}))
  expect(stores.at(-1)!.bytes).toBe(one)
})

it('computes no cells anew when only the layers over one another change', async () => {
  const cells = vi.fn(toneStyle.cells)
  const registry = createRegistry([{ ...toneStyle, cells }])
  const recipe = parseRecipe({ version: 1, style: { id: 'tone', params: { mark: 'block' } } }, registry)
  const renderer = createRenderer(registry)
  const photo = portrait(120, 150)
  await renderer.cells(photo, recipe)
  await renderer.cells(photo, { ...recipe, backdrop: 'blurred', backdropSoftness: 3, backdropOpacity: 0.5 })
  await renderer.cells(photo, { ...recipe, styleOpacity: 0.5, blend: 'screen' })
  expect(cells).toHaveBeenCalledTimes(1)
})
