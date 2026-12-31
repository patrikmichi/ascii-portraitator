import { useEffect, useRef, useState } from 'react'
import { Skeleton } from '@/components/ui/skeleton'
import type { Picturable } from '../engine'
import { paint } from './bitmaps'
import type { EditorPhoto } from './photo'
import { useThumbnail, type Thumbnail } from './thumbnails'

/** A recipe drawn on the photo, filling its place, drawn for a shorter edge of `edge` pixels. */
export function LookPicture({ photo, slot, recipe, edge }: { photo: EditorPhoto | undefined; slot: string; recipe: Picturable; edge?: number }) {
  const drawn = useThumbnail(photo, slot, recipe, edge)
  // While the same photo is drawn anew, for example once it is cut out, the last picture stays.
  const [last, setLast] = useState<{ image: ImageData; thumbnail: Thumbnail }>()
  if (photo && drawn && (last?.thumbnail !== drawn || last.image !== photo.image)) setLast({ image: photo.image, thumbnail: drawn })
  const same = last && photo && last.image === photo.image
  const thumbnail = drawn ?? (same ? last.thumbnail : undefined)
  const canvas = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const target = canvas.current
    // One that was let go has no size, and what the canvas shows of it stays.
    if (target && thumbnail && thumbnail !== 'failed' && thumbnail.width) paint(target, thumbnail)
  }, [thumbnail])

  if (thumbnail === 'failed') {
    return <span className="flex size-full items-center justify-center p-1 text-center text-xs">Could not render</span>
  }
  if (!thumbnail) return <Skeleton className="size-full rounded-none" />
  // A portrait's face is above the middle.
  return <canvas ref={canvas} aria-hidden="true" data-thumbnail={slot} className="size-full object-cover object-[50%_30%]" />
}
