import { expect, test } from 'vitest'
import { parseGraph } from '../../../src/effects'
import { drawJob, type Job } from '../../../src/editor/canvas/drawJob'
import { createPreviewStore } from '../../../src/editor/canvas/previewStore'
import type { Drawer } from '../../../src/editor/render'

const job = { photo: {}, graph: parseGraph({ version: 3, nodes: [] }), nodes: [], life: {}, key: 'a' } as unknown as Job

/** A drawing that ends when it is told to, with a picture that knows whether it was closed. */
function late() {
  const picture = { width: 1, height: 1, closed: false, close: () => void (picture.closed = true) }
  let end!: () => void
  const drawn = new Promise((resolve) => (end = () => resolve(picture)))
  return { drawer: { draw: () => drawn } as unknown as Drawer, picture, end }
}

test('a picture that arrives after its node was removed or changed in what it needs is closed and not shown', async () => {
  const store = createPreviewStore()
  const { drawer, picture, end } = late()
  let stale = false
  const done = drawJob(drawer, store, 'ascii', job, () => stale, () => false)
  stale = true
  end()
  await done
  expect(picture.closed).toBe(true)
  expect(store.ids()).not.toContain('ascii')
})

test('a picture of an earlier change is shown while the newest is still to come', async () => {
  const store = createPreviewStore()
  const { drawer, picture, end } = late()
  const done = drawJob(drawer, store, 'ascii', job, () => false, () => false)
  end()
  await done
  expect(store.get('ascii')).toEqual({ picture, busy: true })
})
