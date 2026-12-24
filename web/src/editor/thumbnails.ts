import { useCallback, useSyncExternalStore } from 'react'
import { createRenderer, type Recipe } from '../engine'
import { registry } from '../effects'
import type { EditorPhoto } from './photo'

export type Thumbnail = ImageData | 'failed' | undefined

interface Job {
  photo: EditorPhoto
  key: string
  recipe: Recipe
  listeners: Set<() => void>
}

/** Drawn larger than shown and scaled down, which keeps fine cells from shimmering. */
const drawnEdge = 480
/** The shorter edge of a thumbnail: twice the width of a card, for dense screens. */
const keptEdge = 208

function shrink(image: ImageData): ImageData {
  const scale = Math.min(1, keptEdge / Math.min(image.width, image.height))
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
      const results = resultsOf(job.photo)
      try {
        renderer ??= createRenderer(registry)
        results.set(job.key, shrink((await renderer.render(job.photo, job.recipe, { size: drawnEdge })).image))
      } catch (error) {
        console.warn(`The thumbnail ${job.key} could not be drawn`, error)
        results.set(job.key, 'failed')
      }
      for (const listener of job.listeners) listener()
    }
    busy = false
    pump()
  })
}

/** The picture of a recipe on a photo. `key` changes whenever the recipe does. */
export function useThumbnail(photo: EditorPhoto | undefined, key: string, recipe: Recipe): Thumbnail {
  const subscribe = useCallback(
    (changed: () => void) => {
      if (!photo || resultsOf(photo).has(key)) return () => {}
      let job = queue.find((each) => each.photo === photo && each.key === key)
      if (!job) queue.push((job = { photo, key, recipe, listeners: new Set() }))
      job.listeners.add(changed)
      pump()
      return () => {
        job.listeners.delete(changed)
        const at = queue.indexOf(job)
        if (at >= 0 && !job.listeners.size) queue.splice(at, 1)
      }
    },
    // The key stands for the recipe.
    [photo, key],
  )
  return useSyncExternalStore(subscribe, () => photo && resultsOf(photo).get(key))
}
