import { useCallback, useEffect, useRef, useState } from 'react'
import type { Bitmap, Graph } from '../../engine'
import type { Clock } from '../motion/clock'
import { frameAt, frameCount, phaseAt, secondsOf } from '../motion/recipe'
import { useHeldTime, usePlaying } from '../motion/useClock'
import type { EditorPhoto } from '../photo'
import { createDrawer } from '../render'
import { drawJob, type Job } from './drawJob'
import { jobGraph, keysOf } from './jobs'
import { needsOf } from './needs'
import { bringsMotion } from './nodeRecipes'
import { createPreviewQueue } from './previewQueue'
import { createPreviewStore } from './previewStore'

const ids = new WeakMap<object, number>()
let count = 0
const idOf = (value: object | undefined) => {
  if (!value) return 0
  if (!ids.has(value)) ids.set(value, ++count)
  return ids.get(value)!
}

const parts = ({ image, mask, faces, picture, crop, turn }: EditorPhoto, pictures: Readonly<Record<string, Bitmap>>) =>
  JSON.stringify([idOf(image), idOf(mask), idOf(faces), idOf(picture), crop, turn, Object.entries(pictures).map(([name, each]) => [name, idOf(each)])])

/** What a node's picture is drawn from, and whether it moves. */
interface Plan {
  key: string
  photo: EditorPhoto
  graph: Graph
  nodes: readonly string[]
  moving: boolean
  seconds: number
}

/**
 * A live picture of every node that has one, drawn off the page's thread. `rank` puts the selected
 * and the shown first, as 0, then the visible. While the clock runs, those of rank 0 that move are
 * drawn frame by frame; the others stand, as a frame of each would take the time of theirs.
 */
export function usePreviews(
  graph: Graph,
  names: ReadonlyMap<string, string>,
  photo: EditorPhoto | undefined,
  pictures: Readonly<Record<string, Bitmap>>,
  unopened: ReadonlySet<string> | undefined,
  opening: ReadonlySet<string> | undefined,
  rank: (id: string) => number,
  clock: Clock,
) {
  const [store] = useState(createPreviewStore)
  const playing = usePlaying(clock)
  const held = useHeldTime(clock)
  const ranked = useRef(rank)
  const [queue, setQueue] = useState<ReturnType<typeof createPreviewQueue<Job>>>()
  const asked = useRef(new Map<string, { key: string; life: object }>())
  const plans = useRef(new Map<string, Plan>())
  const [attempt, setAttempt] = useState(0)
  /** Asks again for the picture of a node that could not be drawn. */
  const retry = useCallback((id: string) => {
    asked.current.delete(id)
    setAttempt((last) => last + 1)
  }, [])

  useEffect(() => {
    ranked.current = rank
  })

  useEffect(() => {
    const drawer = createDrawer('preview')
    let gone = false
    const created = createPreviewQueue<Job>(
      (id, job) => {
        const stale = () => gone || asked.current.get(id)?.life !== job.life
        // One that is left to the frames of what plays asks for no still of its own.
        const newest = () => [job.key, ''].includes(asked.current.get(id)?.key ?? '')
        return drawJob(drawer, store, id, job, stale, newest)
      },
      // A frame of what plays takes turns with the pictures in sight, which it would otherwise hold back.
      (id, job) => (job.stop ? 1 : ranked.current(id)),
    )
    asked.current.clear()
    setQueue(created)
    return () => {
      gone = true
      created.clear()
      drawer.dispose()
      for (const id of store.ids()) store.delete(id)
    }
  }, [store])

  useEffect(() => {
    if (!queue || !photo) return
    const needs = needsOf(graph, names, (name) => Object.hasOwn(pictures, name), unopened, opening)
    const keys = keysOf(graph)
    const shared = parts(photo, pictures)
    const nodes = graph.nodes.map(({ id }) => id)
    const drawn = { ...photo, pictures }
    const planned = new Map<string, Plan>()
    for (const { id, type } of graph.nodes) {
      const need = needs.get(id)
      // A comparison has no picture of its own: it shows those of the two nodes it takes.
      if (need !== undefined || type === 'compare') {
        asked.current.delete(id)
        queue.forget(id)
        store.set(id, { need, busy: false })
        continue
      }
      const base = `${keys.get(id)} ${shared}`
      let plan = plans.current.get(id)
      if (plan?.key !== base) {
        const own = jobGraph(graph, id)
        plan = { key: base, photo: drawn, graph: own, nodes, moving: own.nodes.some(bringsMotion), seconds: secondsOf(own) }
      }
      planned.set(id, plan)
      const last = asked.current.get(id)
      const life = last?.life ?? {}
      // Its frames are drawn as the clock says, and its still picture anew once that stands.
      if (playing && plan.moving && ranked.current(id) === 0 && store.get(id).picture) {
        asked.current.set(id, { key: '', life })
        const now = store.get(id)
        if (now.busy) store.set(id, { ...now, busy: false })
        continue
      }
      const phase = plan.moving && held !== undefined && !playing ? phaseAt(held, plan.seconds) : undefined
      const key = `${base} ${phase}`
      if (last?.key === key) continue
      asked.current.set(id, { key, life })
      store.set(id, { picture: store.get(id).picture, busy: true })
      queue.request(id, { photo: drawn, graph: plan.graph, nodes, life, key, phase })
    }
    plans.current = planned
    for (const id of store.ids()) {
      if (keys.has(id)) continue
      asked.current.delete(id)
      queue.forget(id)
      store.delete(id)
    }
  }, [queue, store, graph, names, photo, pictures, unopened, opening, playing, held, attempt])

  useEffect(() => {
    if (!queue || !playing) return
    /** The frame and the settings each node was last asked for. */
    const sent = new Map<string, string>()
    let tick: number
    const next = () => {
      for (const [id, plan] of document.hidden ? [] : plans.current) {
        const life = asked.current.get(id)?.life
        // Until it has a picture there is nothing to follow: its still one is on the way.
        if (!life || !plan.moving || !store.get(id).picture || ranked.current(id) > 0) continue
        const frame = frameAt(clock.time()!, plan.seconds)
        const mark = `${plan.key} ${frame}`
        if (sent.get(id) === mark) continue
        sent.set(id, mark)
        const { graph, photo, nodes, key } = plan
        queue.request(id, { photo, graph, nodes, life, key, phase: frame / frameCount(plan.seconds), stop: clock.pause })
      }
      tick = requestAnimationFrame(next)
    }
    tick = requestAnimationFrame(next)
    return () => cancelAnimationFrame(tick)
  }, [queue, store, playing, clock])

  return { store, retry }
}
