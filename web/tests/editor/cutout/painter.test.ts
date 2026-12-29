import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { PaintJob } from '../../../src/editor/cutout/paint.worker'

class FakeWorker {
  static made: FakeWorker[] = []
  static broken: 'make' | 'send' | undefined
  onmessage: ((event: { data: unknown }) => void) | null = null
  onerror: ((event: { message: string }) => void) | null = null
  jobs: PaintJob[] = []
  ended = false
  constructor() {
    if (FakeWorker.broken === 'make') throw new Error('No workers here.')
    FakeWorker.made.push(this)
  }
  postMessage(job: PaintJob) {
    if (FakeWorker.broken === 'send') throw new Error('Out of memory.')
    this.jobs.push(job)
  }
  answer() {
    this.onmessage!({ data: { strokes: this.jobs.at(-1)!.strokes.length } })
  }
  terminate() {
    this.ended = true
  }
}

const result = { mask: { width: 2, height: 1, data: new Uint8Array([255, 0]) }, empty: false }
const strokes = (count: number) => Array.from({ length: count }, () => ({ erase: false, radius: 1, points: [0, 0] }))
const painter = () => import('../../../src/editor/cutout/painter')
const made = () => FakeWorker.made[0]!
const sent = () => made().jobs.map((job) => job.strokes.length)
const settled = () => new Promise((resolve) => setTimeout(resolve))

beforeEach(() => {
  vi.resetModules()
  FakeWorker.made = []
  FakeWorker.broken = undefined
  vi.stubGlobal('Worker', FakeWorker)
})
afterEach(() => vi.unstubAllGlobals())

it('paints one preview at a time and then only the latest asked for, but every request of a save', async () => {
  const { paintOver } = await painter()
  const previews = [1, 2, 3].map((count) => {
    const stop = new AbortController()
    return { stop, done: paintOver(result, strokes(count), stop.signal).catch(() => 'dropped') }
  })
  previews[1]!.stop.abort()
  const saved = paintOver(result, strokes(9))
  expect(sent()).toEqual([1])
  for (let i = 0; i < 3; i++) made().answer()
  expect(sent()).toEqual([1, 3, 9])
  expect(await Promise.all([...previews.map((each) => each.done), saved])).toEqual([{ strokes: 1 }, 'dropped', { strokes: 3 }, { strokes: 9 }])
})

it('gives up the worker and its masks once released, after the save that waits for them', async () => {
  const { paintOver, releaseBrush } = await painter()
  const first = paintOver(result, strokes(1), new AbortController().signal)
  const saved = paintOver(result, strokes(2))
  releaseBrush()
  made().answer()
  expect(made().ended).toBe(false)
  made().answer()
  await Promise.all([first, saved])
  expect(made().ended).toBe(true)
  // The next one has a worker of its own, which is sent the mask again.
  void paintOver(result, strokes(1))
  expect(FakeWorker.made[1]!.jobs[0]!.base).toBeDefined()
})

it('rejects where the worker cannot be made', async () => {
  const { paintOver } = await painter()
  FakeWorker.broken = 'make'
  let thrown = false
  let answer: Promise<unknown> | undefined
  try {
    answer = paintOver(result, strokes(1))
  } catch {
    thrown = true
  }
  expect(thrown).toBe(false)
  await expect(answer).rejects.toThrow('No workers here.')
})

it('sends the mask again after a job that could not be sent', async () => {
  const { paintOver } = await painter()
  FakeWorker.broken = 'send'
  let thrown = false
  let answer: Promise<unknown> | undefined
  try {
    answer = paintOver(result, strokes(1))
  } catch {
    thrown = true
  }
  expect(thrown).toBe(false)
  await expect(answer).rejects.toThrow('Out of memory.')
  FakeWorker.broken = undefined
  void paintOver(result, strokes(1))
  await settled()
  expect(made().jobs.at(-1)!.base).toBeDefined()
})
