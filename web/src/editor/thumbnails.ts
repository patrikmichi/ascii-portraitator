import { useCallback, useSyncExternalStore } from 'react'
import type { Recipe } from '../engine'
import type { EditorPhoto } from './photo'
import { createDrawer } from './render'

export type Thumbnail = ImageBitmap | 'failed' | undefined

interface Job {
  photo: EditorPhoto
  slot: string
  recipe: Recipe
  /** The shorter edge it is shown at. */
  edge: number
  listeners: Set<() => void>
}

/** Drawn larger than shown and scaled down, which keeps fine cells from shimmering. */
const drawnEdge = 640
/** The shorter edge a card shows, in CSS pixels. */
const cardEdge = 168

const drawer = createDrawer('thumbnail')
const drawn = new WeakMap<EditorPhoto, Map<string, Thumbnail>>()
const queue: Job[] = []
let busy = false

const whenIdle = (work: () => void) =>
  'requestIdleCallback' in window ? requestIdleCallback(work, { timeout: 1000 }) : setTimeout(work, 50)

const resultsOf = (photo: EditorPhoto) => {
  let results = drawn.get(photo)
  if (!results) drawn.set(photo, (results = new Map()))
  return results
}

/** Draws one thumbnail at a time, when the editor has nothing else to do. */
function pump() {
  if (busy || !queue.length) return
  busy = true
  whenIdle(async () => {
    // Undefined when nothing waits any more, for example after a change of tab.
    const job = queue.shift()
    if (job) {
      let thumbnail: Thumbnail
      try {
        // Kept close to the device pixels it is shown in, which leaves little to scale.
        const size = job.edge < cardEdge ? drawnEdge / 2 : drawnEdge
        const picture = await drawer.draw(job.photo, job.recipe, { size, edge: Math.round(job.edge * devicePixelRatio), preview: true })
        thumbnail = picture as ImageBitmap
      } catch (error) {
        console.warn(`The thumbnail ${job.slot} could not be drawn`, error)
        thumbnail = 'failed'
      }
      resultsOf(job.photo).set(job.slot, thumbnail)
      for (const listener of job.listeners) listener()
    }
    busy = false
    pump()
  })
}

/** The picture of a recipe on a photo. `slot` names the recipe, which never changes under one name. */
export function useThumbnail(photo: EditorPhoto | undefined, slot: string, recipe: Recipe, edge = cardEdge): Thumbnail {
  const subscribe = useCallback(
    (changed: () => void) => {
      if (!photo || resultsOf(photo).has(slot)) return () => {}
      let job = queue.find((each) => each.photo === photo && each.slot === slot)
      if (!job) queue.push((job = { photo, slot, recipe, edge, listeners: new Set() }))
      job.listeners.add(changed)
      pump()
      return () => {
        job.listeners.delete(changed)
        const at = queue.indexOf(job)
        if (at >= 0 && !job.listeners.size) queue.splice(at, 1)
      }
    },
    // The slot stands for the recipe and the size.
    [photo, slot],
  )
  return useSyncExternalStore(subscribe, () => photo && resultsOf(photo).get(slot))
}
