/** The pictures of the nodes. Each card listens for its own, so that one draws no other again. */
import type { Picture } from '../bitmaps'

export interface Preview {
  picture?: Picture | undefined
  /** What the node still needs, or why it could not be drawn. */
  need?: string | undefined
  problem?: string | undefined
  busy: boolean
}

const nothing: Preview = { busy: false }

const release = (picture: Picture | undefined) => picture && 'close' in picture && picture.close()

export function createPreviewStore() {
  const previews = new Map<string, Preview>()
  const listeners = new Map<string, Set<() => void>>()
  const told = (id: string) => listeners.get(id)?.forEach((listener) => listener())

  return {
    get: (id: string): Preview => previews.get(id) ?? nothing,
    set(id: string, next: Preview) {
      const last = previews.get(id)
      if (last && last.picture === next.picture && last.need === next.need && last.problem === next.problem && last.busy === next.busy) return
      if (last?.picture !== next.picture) release(last?.picture)
      previews.set(id, next)
      told(id)
    },
    delete(id: string) {
      release(previews.get(id)?.picture)
      previews.delete(id)
      told(id)
    },
    ids: () => [...previews.keys()],
    subscribe(id: string, listener: () => void) {
      let own = listeners.get(id)
      if (!own) listeners.set(id, (own = new Set()))
      own.add(listener)
      return () => void own.delete(listener)
    },
  }
}

export type PreviewStore = ReturnType<typeof createPreviewStore>
