import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createPreview, supportsWebGl2, type PreviewEvents, type PreviewJob } from '../../src/editor/preview'

const engine = vi.hoisted(() => ({
  canvas: new EventTarget(),
  /** The size asked of each rendering started. */
  started: [] as number[],
  /** Settles the renderings in progress, each of which can be settled once. */
  pending: [] as (() => void)[],
}))

vi.mock('../../src/effects', () => ({ registry: {} }))
vi.mock('../../src/engine', () => ({
  RecipeError: class extends Error {},
  createRenderer: () => ({
    context: { canvas: engine.canvas },
    dispose: () => {},
    render: (_photo: unknown, _recipe: unknown, { size }: { size: number }) =>
      new Promise((resolve) => {
        engine.started.push(size)
        engine.pending.push(() => resolve({ image: {} }))
      }),
  }),
}))

let frames: (() => void)[] = []
const frame = async () => {
  for (const run of frames.splice(0)) run()
  await Promise.resolve()
}
const settle = async () => {
  const finish = engine.pending.shift()
  expect(finish, 'no rendering is in progress').toBeDefined()
  finish!()
  await new Promise((resolve) => setTimeout(resolve))
}

beforeEach(() => {
  engine.started = []
  engine.pending = []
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
  expect(engine.started).toEqual([1, 2, 2])
})

it('reports no WebGL2 where there is no canvas off the page', () => {
  vi.stubGlobal('OffscreenCanvas', undefined)
  expect(supportsWebGl2()).toBe(false)
})

it('draws the whole picture before a part of it, and drops the part of an older one', async () => {
  const preview = createPreview(events())
  preview.request(job(1))
  preview.request({ size: 2, region: { x: 0, y: 0, width: 1, height: 1 } } as PreviewJob)
  await frame()
  await settle()
  await frame()
  await settle()
  expect(engine.started).toEqual([1, 2])

  preview.request({ size: 3, region: { x: 0, y: 0, width: 1, height: 1 } } as PreviewJob)
  preview.request(job(4))
  await frame()
  await settle()
  await frame()
  expect(engine.started).toEqual([1, 2, 4])
  preview.dispose()
})
