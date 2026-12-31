import { RecipeError, type Picturable, type Rect } from '../engine'
import type { Picture } from './bitmaps'
import type { EditorPhoto } from './photo'
import { createPreviewScale } from './previewScale'
import { createDrawer } from './render'

export { supportsWebGl2 } from './bitmaps'

export interface PreviewJob {
  photo: EditorPhoto
  recipe: Picturable
  /** Longest edge to draw. */
  size: number
  /** The part to draw of an image of that size, all of it when absent. */
  region?: Rect
  /** Where in its loop a moving picture is drawn; absent for the still one. */
  phase?: number | undefined
  /** A frame of what is playing, which is not waited for. */
  playing?: boolean
}

export interface PreviewEvents {
  /** A request is waiting or being drawn. */
  busy(busy: boolean): void
  drawn(picture: Picture, job: PreviewJob): void
  failed(error: Error): void
  /** The graphics context was lost twice within a minute, and nothing is drawn until `reset`. */
  lost(): void
  /** Whether a setting is being dragged, and nothing on screen needs every pixel. */
  mayShrink?(): boolean
}

const lossWindow = 60_000
/** How long a small picture stays before the full one is drawn, when nothing more is asked. */
const rest = 200
/** The longest edge of the smallest picture, unless less is asked for. */
const smallest = 320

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
  const scale = createPreviewScale()
  /** The picture on screen, or being drawn, has fewer pixels than was asked for. */
  let small = false
  /** The request that is now to be drawn in full. */
  let full: PreviewJob | undefined
  let resting: ReturnType<typeof setTimeout> | undefined
  /** The renderer keeps drawings of a merged picture's nodes, which it is told to let go of with them. */
  let merged = false

  /** What the renderer may keep for the next picture, said while there is or was a merge. */
  const kept = (recipe: Picturable) => {
    const nodes = recipe?.version === 2 ? recipe.nodes.map(({ id }) => id) : []
    const had = merged
    merged = nodes.length > 0
    return merged || had ? { sides: { owner: 'stage', nodes } } : {}
  }

  /** Draws in full what was drawn small. */
  const sharpen = () => {
    clearTimeout(resting)
    if (!small || drawing || next || !latest) return
    next = full = latest
    schedule()
  }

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
    let size = job.size
    if (!job.region && job !== full && events.mayShrink?.()) {
      size = Math.max(Math.min(smallest, size), Math.round(size * scale.value))
    }
    if (!job.region) small = size < job.size
    try {
      watch()
      const picture = await renderer.draw(
        job.photo,
        job.recipe,
        { size, preview: true, ...(job.region && { region: job.region }), ...(job.phase !== undefined && { phase: job.phase }), ...kept(job.recipe) },
        job.region ? undefined : (ms) => scale.note(ms, size / job.size),
      )
      events.drawn(picture, job)
      // What is on screen is as good as it gets while the next frame is on its way.
      if (job.playing) events.busy(false)
      // The renderer replaces a context that was lost while it drew.
      watch()
    } catch (error) {
      // A rendering that failed discards its context, which is no loss of its own.
      unwatch()
      if (!job.region) small = false
      // The whole picture still stands where only the sharp part of it could not be drawn.
      if (job.region) return console.warn('The part in sight could not be drawn sharp', error)
      if (!(error instanceof RecipeError)) lose()
      if (!gaveUp) events.failed(error instanceof Error ? error : new Error(String(error)))
    } finally {
      drawing = false
      if (next || part) schedule()
      // Busy until the full picture is there, which the frames of a motion never are.
      else if (!small || job.playing) events.busy(false)
      else if (events.mayShrink?.()) resting = setTimeout(sharpen, rest)
      else sharpen()
    }
  }

  const schedule = () => {
    if (!frame && !drawing && !gaveUp) frame = requestAnimationFrame(run)
  }

  function request(job: PreviewJob) {
    if (job.region) part = job
    else {
      clearTimeout(resting)
      next = latest = job
      // A part of what was asked for before is of no use now.
      part = undefined
    }
    if (gaveUp) return
    if (!job.playing) events.busy(true)
    schedule()
  }

  return {
    request,
    /** Draws in full at once what was drawn small, when a drag ends. */
    settle: sharpen,
    reset() {
      unwatch()
      renderer.dispose()
      renderer = createDrawer('preview')
      losses = []
      gaveUp = false
      if (latest) request(latest)
    },
    dispose() {
      clearTimeout(resting)
      cancelAnimationFrame(frame)
      frame = 0
      next = part = undefined
      unwatch()
      renderer.dispose()
    },
  }
}
