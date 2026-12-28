import { afterEach, expect, it, vi } from 'vitest'
import type { Photo, Recipe } from '../../src/engine'
import type { Message, Reply } from '../../src/editor/render'

vi.mock('../../src/effects', () => ({ registry: {} }))
vi.mock('../../src/engine', () => ({
  RecipeError: class extends Error {
    constructor(readonly field: string, problem: string) {
      super(`${field}: ${problem}`)
    }
  },
  createRenderer: () => ({ context: { canvas: new EventTarget() }, dispose: () => {}, render: async () => ({ image: 'in the page' }) }),
}))

/** A worker that keeps what it is told and answers only when the test does. */
class Fake {
  static made: Fake[] = []
  posted: Message[] = []
  onmessage?: (event: { data: Reply }) => void
  onerror?: (event: { message: string }) => void
  constructor() {
    Fake.made.push(this)
  }
  postMessage(message: Message) {
    this.posted.push(message)
  }
  terminate() {}
  say(data: Reply) {
    this.onmessage!({ data })
  }
}

async function drawing(supported = true) {
  vi.resetModules()
  Fake.made = []
  vi.stubGlobal('Worker', Fake)
  const { createDrawer } = await import('../../src/editor/render')
  const drawer = createDrawer('preview')
  const count = async (photo: Photo) => {
    void createDrawer('histogram').count(photo, {} as Recipe, { size: 1 })
    await new Promise((resolve) => setTimeout(resolve))
  }
  const release = () => createDrawer('histogram').dispose()
  const draw = async (photo: Photo) => {
    const picture = drawer.draw(photo, {} as Recipe, { size: 1 })
    const worker = Fake.made.at(-1)!
    if (!worker.posted.length) worker.say({ type: 'ready', supported })
    await new Promise((resolve) => setTimeout(resolve))
    return { picture, worker }
  }
  return { draw, count, release }
}

afterEach(() => vi.unstubAllGlobals())

const image = () => ({ width: 1, height: 1, data: new Uint8ClampedArray(4) })
const mask = () => ({ width: 1, height: 1, data: new Uint8Array(1) })
const sent = (worker: Fake) => worker.posted.splice(0).map((each) => each.type)

it('sends a photo and its mask once, and lets go of what nothing draws from any more', async () => {
  const { draw } = await drawing()
  const photo = { image: image(), mask: mask() }
  const { worker } = await draw(photo)
  expect(sent(worker)).toEqual(['put', 'put', 'draw'])
  await draw({ ...photo, crop: { x: 0, y: 0, width: 1, height: 1 } })
  expect(sent(worker)).toEqual(['draw'])
  await draw({ ...photo, mask: mask() })
  expect(sent(worker)).toEqual(['put', 'drop', 'draw'])
})

it('lets go of what a channel alone drew from when it is done with', async () => {
  const { draw, count, release } = await drawing()
  const first = { image: image() }
  const { worker } = await draw(first)
  await count(first)
  await draw({ image: image() })
  sent(worker)
  release()
  expect(sent(worker)).toEqual(['drop', 'dispose'])
})

it('copies large pixels a strip a task, and asks for the drawing only when the worker has them all', async () => {
  const { draw } = await drawing()
  const data = new Uint8ClampedArray(2000 * 1500 * 4).map((_, i) => i % 251)
  const { picture, worker } = await draw({ image: { width: 2000, height: 1500, data } })
  const posted = () => worker.posted.map((each) => each.type)
  // The first strip has gone by now, and the rest follow in tasks of their own.
  expect(posted()).not.toContain('draw')
  await vi.waitFor(() => expect(posted()).toContain('draw'))
  const parts = worker.posted.filter((each) => each.type === 'part')
  expect(posted()).toEqual(['open', ...parts.map(() => 'part'), 'draw'])
  expect(Math.max(...parts.map((each) => each.data.byteLength))).toBeLessThanOrEqual(4 * 1024 * 1024)
  const sentBytes = new Uint8Array(data.length)
  for (const { at, data: strip } of parts) sentBytes.set(new Uint8Array(strip), at)
  expect(Buffer.from(sentBytes.buffer).equals(Buffer.from(data.buffer))).toBe(true)
  expect(data.length).toBe(2000 * 1500 * 4)
  const asked = worker.posted.at(-1) as { id: number }
  worker.say({ type: 'drawn', id: asked.id, picture: 'drawn' as unknown as ImageBitmap })
  await expect(picture).resolves.toBe('drawn')
})

it('names the rejected setting again in what comes back', async () => {
  const { draw } = await drawing()
  const { picture, worker } = await draw({ image: image() })
  const asked = worker.posted.find((each) => each.type === 'draw')!
  worker.say({ type: 'failed', id: (asked as { id: number }).id, field: 'style.params', message: 'no such character' })
  await expect(picture).rejects.toMatchObject({ field: 'style.params', message: 'style.params: no such character' })
})

it('draws in the page where the worker cannot', async () => {
  const { draw } = await drawing(false)
  const { picture } = await draw({ image: image() })
  await expect(picture).resolves.toBe('in the page')
})

it('draws in the page where no worker can be started', async () => {
  vi.resetModules()
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  vi.stubGlobal(
    'Worker',
    class {
      constructor() {
        throw new Error('SecurityError')
      }
    },
  )
  const { createDrawer } = await import('../../src/editor/render')
  for (const channel of ['preview', 'thumbnail'] as const) {
    await expect(createDrawer(channel).draw({ image: image() }, {} as Recipe, { size: 1 })).resolves.toBe('in the page')
  }
  vi.restoreAllMocks()
})

it('fails what a stopped worker owed, and starts another for the next', async () => {
  const { draw } = await drawing()
  const { picture, worker } = await draw({ image: image() })
  worker.onerror!({ message: 'gone' })
  await expect(picture).rejects.toThrow('gone')
  await draw({ image: image() })
  expect(Fake.made).toHaveLength(2)
})

it('sends how a photo is turned and its background picture along with it', async () => {
  const { draw } = await drawing()
  const { worker } = await draw({ image: image(), picture: image(), turn: { straighten: 3 } })
  const asked = worker.posted.find((each) => each.type === 'draw') as Extract<Message, { type: 'draw' }>
  expect(asked.photo.turn).toEqual({ straighten: 3 })
  expect(worker.posted.filter((each) => each.type === 'put').map((each) => (each as { key: number }).key)).toContain(asked.photo.picture)
})

it('asks for no count that was given up while the worker was starting, and counts again after', async () => {
  vi.resetModules()
  Fake.made = []
  vi.stubGlobal('Worker', Fake)
  const { createDrawer } = await import('../../src/editor/render')
  const drawer = createDrawer('histogram')
  const count = () => drawer.count({ image: image() }, {} as Recipe, { size: 1 })
  const dropped = count()
  drawer.dispose()
  Fake.made[0]!.say({ type: 'ready', supported: true })
  await expect(dropped).resolves.toBeUndefined()
  expect(sent(Fake.made[0]!)).toEqual(['dispose'])
  void count()
  await new Promise((resolve) => setTimeout(resolve))
  expect(sent(Fake.made[0]!)).toEqual(['put', 'draw'])
})
