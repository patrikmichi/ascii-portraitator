import { useCallback, useEffect, useRef, useState } from 'react'
import { forgetAttempts } from './attempts'
import { clearEntries, writeEntries } from './db'
import { createKeeper, type State } from './keeper'
import { own } from './owner'
import type { Session } from './session'

/** Why the work on screen is not being kept. */
export type Trouble = 'newer' | 'damaged' | 'elsewhere' | 'refused' | 'unwritten'

/** How long the editor has to stay up with work brought back, for that to count as sound. */
const sound = 5000

/**
 * Keeps the work on the device as it changes. `state` is it with the settings as they rest, and
 * absent while there is nothing to keep; `resting` is false while a change is still being made,
 * whose settings `latest` adds when the tab is left.
 */
export function useKeeping(session: Session, state: State | undefined, latest: () => State | undefined, restoring: boolean, lost: boolean) {
  const { db, read } = session
  const [owner, setOwner] = useState(session.owner)
  /** What could not be read has been removed, which leaves the store free. */
  const [removed, setRemoved] = useState(false)
  const [unwritten, setUnwritten] = useState(false)
  const stopped = useRef(false)
  const keeper = useRef<ReturnType<typeof createKeeper>>(undefined)
  /** Counts the keepers, each of which is to be handed the work as it stands. */
  const [keepers, setKeepers] = useState(0)
  const unread = read.kind === 'newer' || read.kind === 'damaged' ? read.kind : lost ? 'damaged' : undefined
  const blocked = removed ? undefined : unread
  const first = useRef(true)

  useEffect(() => {
    session.lost = () => setOwner(false)
    // It may have happened before anyone listened.
    if (!session.owner) setOwner(false)
    return () => void (session.lost = undefined)
  }, [session])

  useEffect(() => {
    if (!db || !owner || blocked) return
    // What was read is in the store already, unless another tab has written since.
    const work = first.current && session.owner && read.kind === 'work' ? read : undefined
    first.current = false
    keeper.current = createKeeper(
      (entries) => (stopped.current ? Promise.resolve() : writeEntries(db, entries)),
      (error) => {
        if (error !== undefined) console.warn('The work could not be kept', error)
        setUnwritten(error !== undefined)
      },
      work && { photo: { blob: work.work.photo, id: work.id }, picture: work.work.doc.picture?.file },
    )
    setKeepers((count) => count + 1)
    return () => void (keeper.current = undefined)
  }, [db, owner, blocked, read, session])

  const { photo, name, mask, cutout, doc, positions } = state ?? {}
  useEffect(() => {
    if (state) keeper.current?.save(state)
    // The object is new at every render; what it holds says whether there is anything to write.
  }, [keepers, photo, name, mask, cutout, doc, positions])

  const now = useRef(latest)
  useEffect(() => void (now.current = latest))
  useEffect(() => {
    const flush = () => {
      const last = now.current()
      if (last) keeper.current?.save(last, true)
    }
    const leave = () => {
      flush()
      forgetAttempts()
    }
    const hide = () => document.visibilityState === 'hidden' && flush()
    addEventListener('pagehide', leave)
    addEventListener('visibilitychange', hide)
    return () => {
      removeEventListener('pagehide', leave)
      removeEventListener('visibilitychange', hide)
    }
  }, [])

  useEffect(() => {
    if (restoring) return
    const timer = setTimeout(forgetAttempts, sound)
    return () => clearTimeout(timer)
  }, [restoring])

  /** Keeps this tab's work from now on, over the other's. */
  const takeOver = useCallback(() => {
    void own(() => setOwner(false), true).then((mine) => {
      session.owner = mine
      setOwner(mine)
    })
  }, [session])

  /** Removes work that cannot be read, after which this work is kept. */
  const remove = useCallback(async () => {
    if (db) await clearEntries(db)
    setRemoved(true)
  }, [db])

  /** Removes what is kept and starts the editor anew. */
  const clear = useCallback(async () => {
    stopped.current = true
    try {
      // Another tab would go on writing beside a photo that is gone.
      if (!session.owner) await own(() => {}, true)
      if (db) await clearEntries(db)
      forgetAttempts()
      location.reload()
    } catch (error) {
      stopped.current = false
      throw error
    }
  }, [db, session])

  const trouble: Trouble | undefined =
    blocked ?? (read.kind === 'refused' || !db ? 'refused' : !owner ? 'elsewhere' : unwritten ? 'unwritten' : undefined)
  return { trouble, readable: db !== undefined, takeOver, remove, clear }
}
