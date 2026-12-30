import { useCallback, useEffect, useRef, useState } from 'react'
import { RecipeError, type Recipe } from '../../engine'
import { paint, type Picture } from '../bitmaps'
import type { Clock } from '../motion/clock'
import { frameAt, frameCount, moves, secondsOf, shownPhase } from '../motion/recipe'
import { useHeldTime, usePlaying } from '../motion/useClock'
import type { EditorPhoto } from '../photo'
import { createDrawer } from '../render'
import type { Branches } from './branches'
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
  recipe: Recipe
  life: object
  /** Where in its loop a moving branch is drawn. */
  phase?: number | undefined
  /** A frame of what is playing, which goes to the screen and nowhere else. */
  playing?: boolean
}

const partsOf = ({ image, mask, faces, picture, crop, turn }: EditorPhoto) => [image, mask, faces, picture, crop, turn]

const close = (picture: Picture | undefined) => picture && 'close' in picture && picture.close()

/**
 * A live picture of every branch, drawn by the preview's renderer. While the clock runs, the frames
 * of the moving ones are painted on the canvases they are shown on, and nothing is rendered again.
 */
export function usePreviews(photo: EditorPhoto | undefined, { list, selected }: Branches, clock: Clock) {
  const playing = usePlaying(clock)
  const held = useHeldTime(clock)
  const screens = useRef(new Map<number, HTMLCanvasElement>())
  const attach = useCallback((id: number, canvas: HTMLCanvasElement) => {
    screens.current.set(id, canvas)
    return () => void screens.current.delete(id)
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
    const set = (id: number, part: (last: Preview | undefined) => Preview) =>
      setPreviews((now) => new Map(now).set(id, part(now.get(id))))
    const created = createPreviewQueue<Job>(async (id, job) => {
      const stale = () => gone || lives.current.get(id) !== job.life
      try {
        const picture = await drawer.draw(job.photo, job.recipe, { size, preview: true, ...(job.phase !== undefined && { phase: job.phase }) })
        if (stale()) return void close(picture)
        if (job.playing) {
          const screen = screens.current.get(id)
          if (screen) paint(screen, picture)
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
      queue.request(id, { photo, recipe, life, phase })
    }
    for (const id of lives.current.keys()) {
      if (list.some((branch) => branch.id === id)) continue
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
  })

  const latest = useRef(list)
  latest.current = list
  useEffect(() => {
    if (!queue || !photo || !playing) return
    queue.prefer(undefined)
    /** The frame and the settings each branch was last asked for. */
    const sent = new Map<number, readonly [number, Recipe]>()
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
        queue.request(id, { photo, recipe, life, phase: index / frameCount(seconds), playing: true })
      }
      tick = requestAnimationFrame(next)
    }
    next()
    return () => cancelAnimationFrame(tick)
  }, [queue, photo, playing, clock])

  return { previews, attach, retry }
}
