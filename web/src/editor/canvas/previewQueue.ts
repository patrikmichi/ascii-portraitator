/**
 * Draws one preview at a time. Of those waiting, the one of the best rank goes first, and among
 * equals the one drawn longest ago, so that a drag of one node does not hold back the picture it
 * leads to. A newer request for a node takes the place of the one still waiting.
 */
export function createPreviewQueue<Job>(draw: (id: string, job: Job) => Promise<void>, rank: (id: string, job: Job) => number) {
  const waiting = new Map<string, Job>()
  const served = new Map<string, number>()
  let turn = 0
  let busy = false

  const next = async () => {
    if (busy || !waiting.size) return
    busy = true
    let id = ''
    let best = [Infinity, Infinity] as const as readonly [number, number]
    for (const each of waiting.keys()) {
      const at = [rank(each, waiting.get(each)!), served.get(each) ?? 0] as const
      if (at[0] < best[0] || (at[0] === best[0] && at[1] < best[1])) [id, best] = [each, at]
    }
    const job = waiting.get(id)!
    waiting.delete(id)
    served.set(id, ++turn)
    try {
      await draw(id, job)
    } finally {
      busy = false
      void next()
    }
  }

  return {
    request(id: string, job: Job) {
      waiting.set(id, job)
      // Not at once, so that all that is asked for in one turn is there to choose from.
      queueMicrotask(() => void next())
    },
    forget(id: string) {
      waiting.delete(id)
      served.delete(id)
    },
    clear() {
      waiting.clear()
    },
  }
}
