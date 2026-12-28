import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createPreview, type PreviewEvents, type PreviewJob } from '../../src/editor/preview'

/** A drawer whose frames take what the test says: by the pixels of a full one. */
const drawer = vi.hoisted(() => ({
  full: 0,
  sizes: [] as number[],
  pending: [] as (() => void)[],
}))

vi.mock('../../src/editor/render', () => ({
  createDrawer: () => ({
    context: { canvas: new EventTarget() },
    dispose: () => {},
    draw: (_photo: unknown, _recipe: unknown, { size }: { size: number }, timed?: (ms: number) => void) =>
      new Promise((resolve) => {
        drawer.sizes.push(size)
        drawer.pending.push(() => {
          timed?.(drawer.full * (size / 1000) ** 2)
          resolve({})
        })
      }),
  }),
}))

let frames: (() => void)[] = []
beforeEach(() => {
  vi.useFakeTimers()
  drawer.sizes = []
  drawer.pending = []
  frames = []
  vi.stubGlobal('requestAnimationFrame', (run: () => void) => frames.push(run))
  vi.stubGlobal('cancelAnimationFrame', () => {})
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

/** Draws what waits for a frame, and lets it arrive. */
async function arrive() {
  for (const run of frames.splice(0)) run()
  await vi.advanceTimersByTimeAsync(0)
  for (const finish of drawer.pending.splice(0)) finish()
  await vi.advanceTimersByTimeAsync(0)
}

function editor(ms: number) {
  drawer.full = ms
  const state = { moving: true, busy: false, drawn: [] as number[] }
  const events: PreviewEvents = {
    busy: (busy) => (state.busy = busy),
    drawn: () => state.drawn.push(drawer.sizes.at(-1)!),
    failed: vi.fn(),
    lost: vi.fn(),
    mayShrink: () => state.moving,
  }
  const preview = createPreview(events)
  const ask = async (times: number) => {
    for (let i = 0; i < times; i++) {
      preview.request({ size: 1000 } as PreviewJob)
      await arrive()
    }
  }
  return { preview, state, ask }
}

it('draws every frame of a drag in full where frames are fast', async () => {
  const { ask, state } = editor(20)
  await ask(5)
  expect(state.drawn).toEqual([1000, 1000, 1000, 1000, 1000])
  expect(state.busy).toBe(false)
})

it('draws smaller while dragged where frames are slow, and in full as soon as the drag ends', async () => {
  const { preview, state, ask } = editor(200)
  await ask(3)
  expect(state.drawn).toEqual([1000, 1000, 375])
  // Busy for as long as the picture on screen is not the one asked for.
  expect(state.busy).toBe(true)
  state.moving = false
  preview.settle()
  await arrive()
  expect(state.drawn.at(-1)).toBe(1000)
  expect(state.busy).toBe(false)
  await arrive()
  expect(state.drawn).toHaveLength(4)
})

it('draws in full when a drag rests, and small again as it goes on', async () => {
  const { state, ask } = editor(200)
  await ask(3)
  await vi.advanceTimersByTimeAsync(200)
  await arrive()
  expect(state.drawn).toEqual([1000, 1000, 375, 1000])
  expect(state.busy).toBe(false)
  await ask(1)
  expect(state.drawn.at(-1)).toBe(375)
})

it('draws in full what was still being drawn small when the drag ended', async () => {
  const { preview, state, ask } = editor(200)
  await ask(2)
  preview.request({ size: 1000 } as PreviewJob)
  for (const run of frames.splice(0)) run()
  state.moving = false
  preview.settle()
  await arrive()
  await arrive()
  expect(state.drawn.slice(2)).toEqual([375, 1000])
  expect(state.busy).toBe(false)
})

it('draws in full outside a drag, however slow', async () => {
  const { state, ask } = editor(900)
  state.moving = false
  await ask(4)
  expect(state.drawn).toEqual([1000, 1000, 1000, 1000])
})
