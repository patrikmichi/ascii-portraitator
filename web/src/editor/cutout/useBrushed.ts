import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import type { Mask } from '../../masking/types'
import { foundMask, type Stroke } from './mask'
import type { PaintJob } from './paint.worker'

type Result = { mask: Mask; empty: boolean }

let worker: Worker | undefined
/** The mask the worker paints over. */
let held: Mask | undefined
/** Those waiting for the worker, which answers in turn. */
const waiting: { resolve(mask: Mask): void; reject(reason: Error): void }[] = []

/** The mask of a result with the strokes painted over it, or over a full one where no subject was found. */
export function paintOver({ mask, empty }: Result, strokes: readonly Stroke[]): Promise<Mask> {
  if (!worker) {
    worker = new Worker(new URL('./paint.worker.ts', import.meta.url), { type: 'module' })
    worker.onmessage = ({ data }: MessageEvent<Mask>) => waiting.shift()?.resolve(data)
    worker.onerror = (event) => {
      worker!.terminate()
      worker = held = undefined
      for (const each of waiting.splice(0)) each.reject(new Error(event.message || 'The brush worker stopped.'))
    }
  }
  const { width, height, data } = mask
  const job: PaintJob = { strokes, ...(held !== mask && { base: { width, height, data: empty ? undefined : data } }) }
  held = mask
  worker.postMessage(job)
  return new Promise((resolve, reject) => waiting.push({ resolve, reject }))
}

/**
 * The mask as it stands: the one found or read, with what was brushed over it. While `painting`,
 * it is the one of the strokes before, and never one brushed over another mask.
 */
export function useBrushed(result: Result | undefined, strokes: readonly Stroke[] | undefined) {
  const [done, setDone] = useState<{ base: Mask; strokes: readonly Stroke[]; mask: Mask | undefined }>()
  useEffect(() => {
    if (!result || !strokes) return
    let wanted = true
    paintOver(result, strokes).then(
      (mask) => wanted && setDone({ base: result.mask, strokes, mask }),
      (error: unknown) => {
        if (!wanted) return
        console.warn('The brush strokes could not be painted', error)
        toast.error('The brush strokes could not be applied.')
        setDone({ base: result.mask, strokes, mask: foundMask(result) })
      },
    )
    return () => void (wanted = false)
  }, [result, strokes])
  if (!result || !strokes) return { mask: foundMask(result), painting: false }
  const fits = done?.base === result.mask
  return { mask: fits ? done.mask : foundMask(result), painting: !fits || done.strokes !== strokes }
}
