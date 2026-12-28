import { expect, it } from 'vitest'
import { judged } from './trace'

const busy = { at: 10, ms: 130, ran: 128 }
const waiting = { at: 300, ms: 107, ran: 7 }

it('holds a task to its whole length, or by the run time to what the thread ran of it', () => {
  const counted = [
    { at: 10, ms: 129 },
    { at: 301, ms: 106 },
  ]
  expect(judged(counted, [busy, waiting], false)).toEqual([129, 106])
  expect(judged(counted, [busy, waiting], true)).toEqual([128, 7])
})

it('counts whole a task that the trace does not hold, or holds no run time of', () => {
  const before = { at: -140, ms: 109 }
  expect(judged([before], [busy, waiting], true)).toEqual([109])
  expect(judged([{ at: 500, ms: 90 }], [{ at: 500, ms: 90 }], true)).toEqual([90])
})
