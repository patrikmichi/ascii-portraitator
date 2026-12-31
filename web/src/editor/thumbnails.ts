import { useCallback, useSyncExternalStore } from 'react'
import type { Picturable } from '../engine'
import type { EditorPhoto } from './photo'
import { createDrawer } from './render'

export type Thumbnail = ImageBitmap | 'failed' | undefined

interface Job {
  photo: EditorPhoto
  slot: string
  recipe: Picturable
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

/**
 * How many previews of layers are kept for a photo. Every change to a layer makes one, while the
 * looks of the gallery are as many as there are and stay.
 */
const layersKept = 24
/** The slots on screen, and by how many cards each is. */
const held = new WeakMap<EditorPhoto, Map<string, number>>()

const hold = (photo: EditorPhoto, slot: string, by: 1 | -1) => {
  let counts = held.get(photo)
  if (!counts) held.set(photo, (counts = new Map()))
  counts.set(slot, (counts.get(slot) ?? 0) + by)
}

/** Lets go of the previews of layers over the number kept, the longest unused first, but none on screen. */
function trim(photo: EditorPhoto) {
  const results = resultsOf(photo)
  const layers = [...results.keys()].filter((slot) => slot.startsWith('layer '))
  let over = layers.length - layersKept
  for (const slot of layers) {
    if (over <= 0) return
    if (held.get(photo)?.get(slot)) continue
    const thumbnail = results.get(slot)
    if (thumbnail && thumbnail !== 'failed') thumbnail.close()
    results.delete(slot)
    held.get(photo)?.delete(slot)
    over--
  }
}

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
      trim(job.photo)
    }
    busy = false
    pump()
  })
}

/** The picture of a recipe on a photo. `slot` names the recipe, which never changes under one name. */
export function useThumbnail(photo: EditorPhoto | undefined, slot: string, recipe: Picturable, edge = cardEdge): Thumbnail {
  const subscribe = useCallback(
    (changed: () => void) => {
      if (!photo) return () => {}
      hold(photo, slot, 1)
      const results = resultsOf(photo)
      if (results.has(slot)) {
        // Used again, it is let go last.
        const known = results.get(slot)
        results.delete(slot)
        results.set(slot, known)
        return () => hold(photo, slot, -1)
      }
      let job = queue.find((each) => each.photo === photo && each.slot === slot)
      if (!job) queue.push((job = { photo, slot, recipe, edge, listeners: new Set() }))
      job.listeners.add(changed)
      pump()
      return () => {
        hold(photo, slot, -1)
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
