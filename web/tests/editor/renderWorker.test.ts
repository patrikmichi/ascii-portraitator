import { expect, it, vi } from 'vitest'

const finishing = vi.hoisted(() => [] as (() => void)[])

vi.mock('../../src/effects', () => ({ registry: {} }))
vi.mock('../../src/editor/bitmaps', () => ({ supportsWebGl2: () => true, shrink: vi.fn() }))
vi.mock('../../src/engine', () => ({
  RecipeError: class extends Error {},
  createRenderer: () => ({
    context: { canvas: new EventTarget() },
    dispose: () => {},
    renderBitmap: () => new Promise((resolve) => finishing.push(() => resolve({}))),
    finished: async () => 1,
  }),
}))

it('keeps nothing of one drawing for the next', async () => {
  const self = { postMessage: vi.fn(), onmessage: (_: { data: unknown }) => {} }
  vi.stubGlobal('self', self)
  const settled = vi.spyOn(Promise, 'allSettled')
  await import('../../src/editor/render.worker')
  const ask = (id: number) => self.onmessage({ data: { type: 'draw', id, channel: 'preview', photo: { image: 1 }, recipe: {}, options: {} } })
  /** What each drawing was made to wait for. */
  const before = () => (settled.mock.calls.at(-1)![0] as unknown[])[0] as Promise<unknown> | undefined
  const finish = async () => {
    for (const each of finishing.splice(0)) each()
    await new Promise((resolve) => setTimeout(resolve))
  }

  ask(1)
  ask(2)
  const first = before()!
  await finish()
  await expect(first).resolves.toBeUndefined()
  // With nothing being drawn there is nothing to wait for.
  ask(3)
  expect(before()).toBeUndefined()
  await finish()
  vi.unstubAllGlobals()
})
