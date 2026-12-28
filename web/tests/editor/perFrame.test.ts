import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { perFrame } from '../../src/lib/perFrame'

let frames: (() => void)[] = []
beforeEach(() => {
  vi.useFakeTimers()
  frames = []
  vi.stubGlobal('requestAnimationFrame', (run: () => void) => frames.push(run))
  vi.stubGlobal('cancelAnimationFrame', (id: number) => delete frames[id - 1])
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})
const frame = () => frames.splice(0).forEach((run) => run?.())

it('passes on the newest value once a frame, and only after the frame', () => {
  const passed: number[] = []
  const passing = perFrame<number>((value) => passed.push(value))
  for (let i = 1; i <= 50; i++) passing.push(i)
  expect(passed).toEqual([])
  frame()
  // The frame is painted before the task that follows it.
  expect(passed).toEqual([])
  vi.runAllTimers()
  expect(passed).toEqual([50])
  passing.push(51)
  frame()
  vi.runAllTimers()
  expect(passed).toEqual([50, 51])
})

it('passes on what waits at once when asked, and never twice', () => {
  const passed: number[] = []
  const passing = perFrame<number>((value) => passed.push(value))
  passing.push(1)
  passing.flush()
  frame()
  vi.runAllTimers()
  passing.flush()
  expect(passed).toEqual([1])
})
