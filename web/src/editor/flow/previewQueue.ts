/**
 * Draws one picture at a time, the preferred branch first. A newer request for a branch takes
 * the place of the one still waiting.
 */
export function createPreviewQueue<Job>(draw: (id: number, job: Job) => Promise<void>) {
  const waiting = new Map<number, Job>()
  let preferred: number | undefined
  let busy = false

  const next = async () => {
    if (busy || !waiting.size) return
    busy = true
    const id = preferred !== undefined && waiting.has(preferred) ? preferred : waiting.keys().next().value!
    const job = waiting.get(id)!
    waiting.delete(id)
    try {
      await draw(id, job)
    } finally {
      busy = false
      void next()
    }
  }

  return {
    request(id: number, job: Job) {
      waiting.set(id, job)
      // Not at once, so that all that is asked for in one turn is there to choose from.
      queueMicrotask(() => void next())
    },
    /** Without one, the branches take turns. */
    prefer(id: number | undefined) {
      preferred = id
    },
    forget(id: number) {
      waiting.delete(id)
    },
    clear() {
      waiting.clear()
    },
  }
}
