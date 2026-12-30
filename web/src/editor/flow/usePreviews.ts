import { useEffect, useRef, useState } from 'react'
import type { Recipe } from '../../engine'
import type { Picture } from '../bitmaps'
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
  busy: boolean
}

interface Job {
  photo: EditorPhoto
  recipe: Recipe
  life: object
}

const partsOf = ({ image, mask, faces, picture, crop, turn }: EditorPhoto) => [image, mask, faces, picture, crop, turn]

const close = (picture: Picture | undefined) => picture && 'close' in picture && picture.close()

/** A live picture of every branch, drawn by the preview's renderer. */
export function usePreviews(photo: EditorPhoto | undefined, { list, selected }: Branches): ReadonlyMap<number, Preview> {
  const [previews, setPreviews] = useState<ReadonlyMap<number, Preview>>(new Map())
  const [queue, setQueue] = useState<ReturnType<typeof createPreviewQueue<Job>>>()
  /** What each branch was last asked to be drawn from. */
  const asked = useRef(new Map<number, readonly unknown[]>())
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
        const picture = await drawer.draw(job.photo, job.recipe, { size, preview: true })
        if (stale()) return void close(picture)
        set(id, (last) => {
          close(last?.picture)
          return { picture, busy: false }
        })
      } catch (error) {
        if (stale()) return
        console.warn('A branch could not be drawn', error)
        asked.current.delete(id)
        set(id, (last) => ({ picture: last?.picture, problem: error instanceof Error ? error.message : String(error), busy: false }))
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
  }, [])

  useEffect(() => {
    if (!queue || !photo) return
    queue.prefer(selected)
    const parts = partsOf(photo)
    for (const { id, recipe } of list) {
      const next = [...parts, recipe]
      const last = asked.current.get(id)
      if (last?.length === next.length && next.every((each, i) => each === last[i])) continue
      asked.current.set(id, next)
      setPreviews((now) => new Map(now).set(id, { ...now.get(id), busy: true }))
      const life = lives.current.get(id) ?? {}
      lives.current.set(id, life)
      queue.request(id, { photo, recipe, life })
    }
    for (const id of asked.current.keys()) {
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

  return previews
}
