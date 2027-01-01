import { useCallback, useEffect, useRef, useState } from 'react'
import type { Bitmap, Graph } from '../../engine'
import type { EditorPhoto } from '../photo'
import { createDrawer } from '../render'
import { drawJob, type Job } from './drawJob'
import { jobGraph, keysOf } from './jobs'
import { needsOf } from './needs'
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

/**
 * A live picture of every node that has one, drawn off the page's thread. `rank` puts the selected
 * and the visible first.
 */
export function usePreviews(
  graph: Graph,
  names: ReadonlyMap<string, string>,
  photo: EditorPhoto | undefined,
  pictures: Readonly<Record<string, Bitmap>>,
  unopened: ReadonlySet<string> | undefined,
  rank: (id: string) => number,
) {
  const [store] = useState(createPreviewStore)
  const ranked = useRef(rank)
  const [queue, setQueue] = useState<ReturnType<typeof createPreviewQueue<Job>>>()
  const asked = useRef(new Map<string, { key: string; life: object }>())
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
        const newest = () => asked.current.get(id)?.key === job.key
        return drawJob(drawer, store, id, job, stale, newest)
      },
      (id) => ranked.current(id),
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
    const needs = needsOf(graph, names, (name) => Object.hasOwn(pictures, name), unopened)
    const keys = keysOf(graph)
    const shared = parts(photo, pictures)
    const nodes = graph.nodes.map(({ id }) => id)
    const drawn = { ...photo, pictures }
    for (const { id, type } of graph.nodes) {
      const need = needs.get(id)
      // A comparison has no picture of its own: it shows those of the two nodes it takes.
      if (need !== undefined || type === 'compare') {
        asked.current.delete(id)
        queue.forget(id)
        store.set(id, { need, busy: false })
        continue
      }
      const key = `${keys.get(id)} ${shared}`
      const last = asked.current.get(id)
      if (last?.key === key) continue
      const life = last?.life ?? {}
      asked.current.set(id, { key, life })
      store.set(id, { picture: store.get(id).picture, busy: true })
      queue.request(id, { photo: drawn, graph: jobGraph(graph, id), nodes, life, key })
    }
    for (const id of store.ids()) {
      if (keys.has(id)) continue
      asked.current.delete(id)
      queue.forget(id)
      store.delete(id)
    }
  }, [queue, store, graph, names, photo, pictures, unopened, attempt])

  return { store, retry }
}
