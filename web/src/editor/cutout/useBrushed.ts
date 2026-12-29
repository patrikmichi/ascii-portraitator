import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import type { Mask } from '../../masking/types'
import { foundMask, type Stroke } from './mask'
import { paintOver, releaseBrush, type Brushable } from './painter'

/** The strokes each painted mask holds, by which a picture drawn with it is known to show them. */
export const paintedWith = new WeakMap<Mask, readonly Stroke[]>()

/**
 * The mask as it stands: the one found or read, with what was brushed over it. While `painting`,
 * it is the one of the strokes before, and never one brushed over another mask.
 */
export function useBrushed(result: Brushable | undefined, strokes: readonly Stroke[] | undefined) {
  const [done, setDone] = useState<{ base: Mask; strokes: readonly Stroke[]; mask: Mask | undefined; failed?: true }>()
  // What was painted over another mask, or is brushed no more, is let go.
  if (done && (!strokes || done.base !== result?.mask)) setDone(undefined)
  useEffect(() => {
    if (!result || !strokes) return releaseBrush()
    const stop = new AbortController()
    paintOver(result, strokes, stop.signal).then(
      (mask) => {
        if (stop.signal.aborted) return
        paintedWith.set(mask, strokes)
        setDone({ base: result.mask, strokes, mask })
      },
      (error: unknown) => {
        if (stop.signal.aborted) return
        console.warn('The brush strokes could not be painted', error)
        toast.error('The brush strokes could not be applied.')
        setDone({ base: result.mask, strokes, mask: foundMask(result), failed: true })
      },
    )
    return () => stop.abort()
  }, [result, strokes])
  if (!result || !strokes) return { mask: foundMask(result), painting: false, failed: false }
  const fits = done?.base === result.mask
  const painting = !fits || done.strokes !== strokes
  return { mask: fits ? done.mask : foundMask(result), painting, failed: !painting && done.failed === true }
}
