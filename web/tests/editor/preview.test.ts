import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createPreview, supportsWebGl2, type PreviewEvents, type PreviewJob } from '../../src/editor/preview'

const engine = vi.hoisted(() => ({
  canvas: new EventTarget(),
  rendered: [] as number[],
  /** Settles the rendering in progress. */
  finish: () => {},
}))

vi.mock('../../src/effects', () => ({ registry: {} }))
vi.mock('../../src/engine', () => ({
  RecipeError: class extends Error {},
  createRenderer: () => ({
    context: { canvas: engine.canvas },
    dispose: () => {},
    render: (_photo: unknown, _recipe: unknown, { size }: { size: number }) =>
      new Promise((resolve) => {
        engine.finish = () => {
          engine.rendered.push(size)
          resolve({ image: {} })
        }
      }),
  }),
}))

let frames: (() => void)[] = []
const frame = async () => {
  for (const run of frames.splice(0)) run()
  await Promise.resolve()
}
const settle = async () => {
  engine.finish()
  await new Promise((resolve) => setTimeout(resolve))
}

beforeEach(() => {
  engine.rendered = []
  frames = []
  vi.stubGlobal('requestAnimationFrame', (run: () => void) => frames.push(run))
  vi.stubGlobal('cancelAnimationFrame', () => {})
})
afterEach(() => vi.unstubAllGlobals())

const job = (size: number) => ({ size }) as PreviewJob
const events = (): PreviewEvents => ({ busy: vi.fn(), drawn: vi.fn(), failed: vi.fn(), lost: vi.fn() })

it('draws the newest request after a context lost while an older one was drawing', async () => {
  const preview = createPreview(events())
  preview.request(job(1))
  await frame()
  await settle()

  preview.request(job(2))
  await frame()
  engine.canvas.dispatchEvent(new Event('webglcontextlost'))
  await settle()
  await frame()
  await settle()
  expect(engine.rendered).toEqual([1, 2, 2])
})

it('reports no WebGL2 where there is no canvas off the page', () => {
  vi.stubGlobal('OffscreenCanvas', undefined)
  expect(supportsWebGl2()).toBe(false)
})
