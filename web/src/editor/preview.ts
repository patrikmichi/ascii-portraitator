import { RecipeError, type Recipe, type Rect } from '../engine'
import type { Picture } from './bitmaps'
import type { EditorPhoto } from './photo'
import { createDrawer } from './render'

export { supportsWebGl2 } from './bitmaps'

export interface PreviewJob {
  photo: EditorPhoto
  recipe: Recipe
  /** Longest edge to draw. */
  size: number
  /** The part to draw of an image of that size, all of it when absent. */
  region?: Rect
}

export interface PreviewEvents {
  /** A request is waiting or being drawn. */
  busy(busy: boolean): void
  drawn(picture: Picture, job: PreviewJob): void
  failed(error: Error): void
  /** The graphics context was lost twice within a minute, and nothing is drawn until `reset`. */
  lost(): void
}

const lossWindow = 60_000

/** Draws the newest request, at most once per frame. */
export function createPreview(events: PreviewEvents) {
  let renderer = createDrawer('preview')
  let next: PreviewJob | undefined
  /** The newest request for a part, drawn once the whole picture is. */
  let part: PreviewJob | undefined
  /** The newest request for the whole, drawn or not, which is what a recovery draws. */
  let latest: PreviewJob | undefined
  let frame = 0
  let drawing = false
  let losses: number[] = []
  let gaveUp = false
  let watched: { canvas: EventTarget; restore: () => void } | undefined

  const lose = () => {
    losses = [...losses.filter((at) => Date.now() - at < lossWindow), Date.now()]
    if (losses.length < 2) return
    gaveUp = true
    events.busy(false)
    events.lost()
  }

  const unwatch = () => {
    watched?.canvas.removeEventListener('webglcontextlost', watched.restore)
    watched = undefined
  }

  /** Draws again when the context is lost between two renderings. */
  const watch = () => {
    const { canvas } = renderer.context
    if (watched?.canvas === canvas) return
    unwatch()
    const restore = () => {
      unwatch()
      lose()
      if (!gaveUp && latest) request(latest)
    }
    canvas.addEventListener('webglcontextlost', restore)
    watched = { canvas, restore }
  }

  const run = async () => {
    frame = 0
    const job = next ?? part
    if (!job || gaveUp) return
    if (job === next) next = undefined
    else part = undefined
    drawing = true
    try {
      watch()
      const picture = await renderer.draw(job.photo, job.recipe, {
        size: job.size,
        ...(job.region && { region: job.region }),
      })
      events.drawn(picture, job)
      // The renderer replaces a context that was lost while it drew.
      watch()
    } catch (error) {
      // A rendering that failed discards its context, which is no loss of its own.
      unwatch()
      // The whole picture still stands where only the sharp part of it could not be drawn.
      if (job.region) return console.warn('The part in sight could not be drawn sharp', error)
      if (!(error instanceof RecipeError)) lose()
      if (!gaveUp) events.failed(error instanceof Error ? error : new Error(String(error)))
    } finally {
      drawing = false
      if (next || part) schedule()
      else events.busy(false)
    }
  }

  const schedule = () => {
    if (!frame && !drawing && !gaveUp) frame = requestAnimationFrame(run)
  }

  function request(job: PreviewJob) {
    if (job.region) part = job
    else {
      next = latest = job
      // A part of what was asked for before is of no use now.
      part = undefined
    }
    if (gaveUp) return
    events.busy(true)
    schedule()
  }

  return {
    request,
    reset() {
      unwatch()
      renderer.dispose()
      renderer = createDrawer('preview')
      losses = []
      gaveUp = false
      if (latest) request(latest)
    },
    dispose() {
      cancelAnimationFrame(frame)
      frame = 0
      next = part = undefined
      unwatch()
      renderer.dispose()
    },
  }
}
