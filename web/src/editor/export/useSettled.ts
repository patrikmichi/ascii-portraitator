import { useEffect, useState } from 'react'
import type { Photo } from '../../engine'

const painted = () => new Promise<void>((done) => requestAnimationFrame(() => setTimeout(done)))

/**
 * Gives the photo once nothing more is to come of it: the newest one, after what its arrival
 * changes has been taken up. Rejects when `signal` is aborted first.
 */
export function useSettled(photo: Photo, pending: boolean) {
  const [state] = useState(() => ({ photo, pending, waiting: new Set<() => void>() }))
  useEffect(() => {
    Object.assign(state, { photo, pending })
    if (!pending) for (const go of state.waiting) go()
  }, [state, photo, pending])

  return async (signal: AbortSignal): Promise<Photo> => {
    while (state.pending) {
      await new Promise<void>((resolve, reject) => {
        const go = () => {
          state.waiting.delete(go)
          signal.removeEventListener('abort', give)
          resolve()
        }
        const give = () => {
          state.waiting.delete(go)
          reject(signal.reason)
        }
        state.waiting.add(go)
        signal.addEventListener('abort', give, { once: true })
      })
      // A mask that lands takes what was brushed on the one before it with it.
      await painted()
    }
    signal.throwIfAborted()
    return state.photo
  }
}
