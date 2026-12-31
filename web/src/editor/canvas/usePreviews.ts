import { useEffect, useRef, useState } from 'react'
import { RecipeError, type Bitmap, type Graph } from '../../engine'
import type { EditorPhoto } from '../photo'
import { createDrawer } from '../render'
import { jobGraph, keysOf, mattePictures } from './jobs'
import { needsOf } from './needs'
import { createPreviewQueue } from './previewQueue'
import { createPreviewStore } from './previewStore'

/** The longest edge of a node's preview. */
const size = 448

interface Job {
  photo: EditorPhoto
  graph: Graph
  /** Every node of the canvas, whose drawings the renderer keeps. */
  nodes: readonly string[]
  /** One token for as long as a node can be drawn, to tell a picture drawn for one that no longer can. */
  life: object
  key: string
}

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
  rank: (id: string) => number,
) {
  const [store] = useState(createPreviewStore)
  const ranked = useRef(rank)
  const [queue, setQueue] = useState<ReturnType<typeof createPreviewQueue<Job>>>()
  const asked = useRef(new Map<string, { key: string; life: object }>())

  useEffect(() => {
    ranked.current = rank
  })

  useEffect(() => {
    const drawer = createDrawer('preview')
    let gone = false
    const created = createPreviewQueue<Job>(
      async (id, job) => {
        const stale = () => gone || asked.current.get(id)?.life !== job.life
        const newest = () => asked.current.get(id)?.key === job.key
        try {
          const { pictures: own } = job.photo
          const picture = await drawer.draw({ ...job.photo, pictures: { ...own, ...mattePictures } }, job.graph, {
            size,
            preview: true,
            sides: { owner: 'canvas', nodes: job.nodes },
          })
          if (stale()) return void ('close' in picture && picture.close())
          // A picture of an earlier change is shown on the way to the newest.
          store.set(id, { picture, busy: !newest() })
        } catch (error) {
          if (stale() || !newest()) return
          if (!(error instanceof RecipeError)) console.warn('A node could not be drawn', error)
          const problem = error instanceof Error ? error.message : String(error)
          store.set(id, { picture: store.get(id).picture, problem, busy: false })
        }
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
    const needs = needsOf(graph, names, (name) => Object.hasOwn(pictures, name))
    const keys = keysOf(graph)
    const shared = parts(photo, pictures)
    const nodes = graph.nodes.map(({ id }) => id)
    const drawn = { ...photo, pictures }
    for (const { id, type } of graph.nodes) {
      // A comparison shows the pictures of the two nodes it takes.
      if (type === 'compare') continue
      const need = needs.get(id)
      if (need !== undefined) {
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
  }, [queue, store, graph, names, photo, pictures])

  return store
}
