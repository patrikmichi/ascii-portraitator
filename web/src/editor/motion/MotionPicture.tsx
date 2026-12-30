import { useEffect, useRef, useState } from 'react'
import type { Look } from '../../looks'
import { paint } from '../bitmaps'
import { LookPicture } from '../LookPicture'
import type { EditorPhoto } from '../photo'
import { createDrawer } from '../render'
import { frameAt, frameCount, secondsOf } from './recipe'

const drawer = createDrawer('thumbnail')
/** The longest edge a moving preview is drawn at. */
const size = 320

/** A ready-made motion on the photo: a still picture, which moves while `playing`. */
export function MotionPicture({ photo, look, playing }: { photo: EditorPhoto | undefined; look: Look; playing: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const [shown, setShown] = useState(false)

  useEffect(() => {
    if (!playing || !photo) return
    let gone = false
    const started = performance.now()
    const seconds = secondsOf(look.recipe)
    const run = async () => {
      let last = -1
      while (!gone) {
        const index = frameAt((performance.now() - started) / 1000, seconds)
        if (index !== last) {
          last = index
          const picture = await drawer.draw(photo, look.recipe, { size, preview: true, phase: index / frameCount(seconds) })
          if (!gone) {
            paint(canvas.current!, picture)
            setShown(true)
          }
          if ('close' in picture) picture.close()
        }
        await new Promise(requestAnimationFrame)
      }
    }
    run().catch((error) => console.warn(`The preview of ${look.id} could not be drawn`, error))
    return () => {
      gone = true
      setShown(false)
    }
  }, [playing, photo, look])

  return (
    <>
      <LookPicture photo={photo} slot={`look:${look.id}`} recipe={look.recipe} />
      <canvas
        ref={canvas}
        aria-hidden="true"
        data-motion={look.id}
        className={`absolute inset-0 size-full object-cover object-[50%_30%] ${shown ? '' : 'invisible'}`}
      />
    </>
  )
}
