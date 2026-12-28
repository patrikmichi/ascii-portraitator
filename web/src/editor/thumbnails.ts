import { useCallback, useSyncExternalStore } from 'react'
import { createRenderer, type Recipe } from '../engine'
import { registry } from '../effects'
import type { EditorPhoto } from './photo'

export type Thumbnail = ImageData | 'failed' | undefined

interface Job {
  photo: EditorPhoto
  slot: string
  recipe: Recipe
  listeners: Set<() => void>
}

/** Drawn larger than shown and scaled down, which keeps fine cells from shimmering. */
const drawnEdge = 640
/** The shorter edge of a thumbnail, close to a card's in device pixels, which leaves little to scale. */
const keptEdge = () => Math.round(168 * devicePixelRatio)

function shrink(image: ImageData): ImageData {
  const scale = Math.min(1, keptEdge() / Math.min(image.width, image.height))
  const source = new OffscreenCanvas(image.width, image.height)
  source.getContext('2d')!.putImageData(image, 0, 0)
  const context = new OffscreenCanvas(Math.round(image.width * scale), Math.round(image.height * scale)).getContext('2d')!
  context.imageSmoothingQuality = 'high'
  context.drawImage(source, 0, 0, context.canvas.width, context.canvas.height)
  return context.getImageData(0, 0, context.canvas.width, context.canvas.height)
}

/** A renderer of their own, so that thumbnails do not undo what the preview's keeps between changes. */
let renderer: ReturnType<typeof createRenderer> | undefined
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
        renderer ??= createRenderer(registry)
        thumbnail = shrink((await renderer.render(job.photo, job.recipe, { size: drawnEdge, preview: true })).image)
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
export function useThumbnail(photo: EditorPhoto | undefined, slot: string, recipe: Recipe): Thumbnail {
  const subscribe = useCallback(
    (changed: () => void) => {
      if (!photo || resultsOf(photo).has(slot)) return () => {}
      let job = queue.find((each) => each.photo === photo && each.slot === slot)
      if (!job) queue.push((job = { photo, slot, recipe, listeners: new Set() }))
      job.listeners.add(changed)
      pump()
      return () => {
        job.listeners.delete(changed)
        const at = queue.indexOf(job)
        if (at >= 0 && !job.listeners.size) queue.splice(at, 1)
      }
    },
    // The slot stands for the recipe.
    [photo, slot],
  )
  return useSyncExternalStore(subscribe, () => photo && resultsOf(photo).get(slot))
}
