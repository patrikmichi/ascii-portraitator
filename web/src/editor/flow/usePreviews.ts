import { useCallback, useEffect, useRef, useState } from 'react'
import { isMerged, RecipeError, type AnyRecipe } from '../../engine'
import { paint, type Picture } from '../bitmaps'
import type { Clock } from '../motion/clock'
import { frameAt, frameCount, moves, secondsOf, shownPhase } from '../motion/recipe'
import { useHeldTime, usePlaying } from '../motion/useClock'
import type { EditorPhoto } from '../photo'
import { createDrawer } from '../render'
import { createPreviewQueue } from './previewQueue'

/** The longest edge of a branch's preview. */
const size = 560

export interface Preview {
  picture?: Picture | undefined
  /** Why the latest could not be drawn. */
  problem?: string | undefined
  /** The settings were turned down, so that the same ones would be again. */
  refused?: boolean
  busy: boolean
}

interface Job {
  photo: EditorPhoto
  recipe: AnyRecipe
  /** The nodes that go into merges, whose drawings are kept for one another. */
  merging: readonly string[]
  life: object
  /** Where in its loop a moving branch is drawn. */
  phase?: number | undefined
  /** A frame of what is playing, which goes to the screen and nowhere else. */
  playing?: boolean
}

const partsOf = ({ image, mask, faces, picture, crop, turn }: EditorPhoto) => [image, mask, faces, picture, crop, turn]

const mergingOf = (list: readonly Shown[]): string[] => [
  ...new Set(list.flatMap(({ recipe }) => (isMerged(recipe) ? recipe.nodes.map((node) => node.id) : []))),
]

const close = (picture: Picture | undefined) => picture && 'close' in picture && picture.close()

/** A branch or a merge, and the picture it draws. */
export interface Shown {
  id: number
  recipe: AnyRecipe
}

/**
 * A live picture of every branch and merge, drawn by the preview's renderer. While the clock runs,
 * the frames of the moving ones are painted on the canvases they are shown on, and nothing is
 * rendered again.
 */
export function usePreviews(photo: EditorPhoto | undefined, list: readonly Shown[], selected: number, clock: Clock) {
  const playing = usePlaying(clock)
  const held = useHeldTime(clock)
  const screens = useRef(new Map<number, Set<HTMLCanvasElement>>())
  const attach = useCallback((id: number, canvas: HTMLCanvasElement) => {
    let shown = screens.current.get(id)
    if (!shown) screens.current.set(id, (shown = new Set()))
    shown.add(canvas)
    return () => void shown.delete(canvas)
  }, [])
  /** What each branch was last asked to be drawn from. */
  const asked = useRef(new Map<number, readonly unknown[]>())
  const [previews, setPreviews] = useState<ReadonlyMap<number, Preview>>(new Map())
  /** Forgets what was asked for, so that the next rendering asks for it again. */
  const retry = useCallback((id: number) => {
    asked.current.delete(id)
    setPreviews((now) => new Map(now).set(id, { picture: now.get(id)?.picture, busy: true }))
  }, [])
  const [queue, setQueue] = useState<ReturnType<typeof createPreviewQueue<Job>>>()
  /** One token for as long as a branch is there, to tell a picture drawn for one that has gone. */
  const lives = useRef(new Map<number, object>())

  useEffect(() => {
    const drawer = createDrawer('preview')
    let gone = false
    /** Whether the renderer may hold drawings for merges. */
    let kept = false
    const set = (id: number, part: (last: Preview | undefined) => Preview) =>
      setPreviews((now) => new Map(now).set(id, part(now.get(id))))
    const created = createPreviewQueue<Job>(async (id, job) => {
      const stale = () => gone || lives.current.get(id) !== job.life
      try {
        const merging = job.merging.length > 0 || isMerged(job.recipe)
        const picture = await drawer.draw(job.photo, job.recipe, {
          size,
          preview: true,
          ...(job.phase !== undefined && { phase: job.phase }),
          // Said also when the last merge is gone, so that what it held is let go.
          ...((merging || kept) && { sides: { owner: 'flow', nodes: [...job.merging], self: String(id) } }),
        })
        kept = merging
        if (stale()) return void close(picture)
        if (job.playing) {
          for (const screen of screens.current.get(id) ?? []) paint(screen, picture)
          close(picture)
          setPreviews((now) => {
            const last = now.get(id)
            return last?.busy || last?.problem ? new Map(now).set(id, { picture: last.picture, busy: false }) : now
          })
          return
        }
        set(id, (last) => {
          close(last?.picture)
          return { picture, busy: false }
        })
      } catch (error) {
        if (stale()) return
        console.warn('A branch could not be drawn', error)
        // What failed is asked for again once something of it changes, and not before.
        if (job.playing) clock.pause()
        const problem = error instanceof Error ? error.message : String(error)
        set(id, (last) => ({ picture: last?.picture, problem, refused: error instanceof RecipeError, busy: false }))
      }
    })
    asked.current.clear()
    setQueue(created)
    return () => {
      gone = true
      created.clear()
      drawer.dispose()
      setPreviews((now) => {
        for (const { picture } of now.values()) close(picture)
        return new Map()
      })
    }
  }, [clock])

  /** The previews as they are now, which what runs outside a rendering reads. */
  const drawn = useRef(previews)
  drawn.current = previews

  useEffect(() => {
    if (!queue || !photo) return
    if (!playing) queue.prefer(selected)
    const parts = partsOf(photo)
    const merging = mergingOf(list)
    for (const { id, recipe } of list) {
      // Its frames are drawn as the clock says, and its still picture anew once that stands.
      if (playing && moves(recipe) && previews.get(id)?.picture) {
        asked.current.delete(id)
        if (!lives.current.has(id)) lives.current.set(id, {})
        continue
      }
      const phase = shownPhase(recipe, held)
      const next = [...parts, recipe, phase]
      const last = asked.current.get(id)
      if (last?.length === next.length && next.every((each, i) => each === last[i])) continue
      asked.current.set(id, next)
      setPreviews((now) => new Map(now).set(id, { ...now.get(id), busy: true }))
      const life = lives.current.get(id) ?? {}
      lives.current.set(id, life)
      queue.request(id, { photo, recipe, merging, life, phase })
    }
    let gone = false
    for (const id of lives.current.keys()) {
      if (list.some((node) => node.id === id)) continue
      gone = true
      asked.current.delete(id)
      lives.current.delete(id)
      queue.forget(id)
      setPreviews((now) => {
        close(now.get(id)?.picture)
        const rest = new Map(now)
        rest.delete(id)
        return rest
      })
    }
    // The renderer lets go of what a node held with the next picture it draws, so one is drawn.
    if (gone && list.length) asked.current.delete(selected)
  })

  const latest = useRef(list)
  latest.current = list
  useEffect(() => {
    if (!queue || !photo || !playing) return
    queue.prefer(undefined)
    /** The frame and the settings each branch was last asked for. */
    const sent = new Map<number, readonly [number, AnyRecipe]>()
    let tick: number
    const next = () => {
      for (const { id, recipe } of latest.current) {
        const life = lives.current.get(id)
        // Until it has a picture there is no canvas to paint on: its still one is on the way.
        if (!life || !moves(recipe) || !drawn.current.get(id)?.picture) continue
        const seconds = secondsOf(recipe)
        const index = frameAt(clock.time()!, seconds)
        const last = sent.get(id)
        if (last?.[0] === index && last[1] === recipe) continue
        sent.set(id, [index, recipe])
        queue.request(id, { photo, recipe, merging: mergingOf(latest.current), life, phase: index / frameCount(seconds), playing: true })
      }
      tick = requestAnimationFrame(next)
    }
    next()
    return () => cancelAnimationFrame(tick)
  }, [queue, photo, playing, clock])

  return { previews, attach, retry }
}
