import { useCallback, useEffect, useRef, useState } from 'react'
import { forgetAttempts } from './attempts'
import { clearEntries, clearIf, openStore, writeEntries, type Entries } from './db'
import { createKeeper, type State } from './keeper'
import { readKept } from './record'
import { takeOver as takeOverSession, type Session } from './session'

/** Why the work on screen is not being kept. */
export type Trouble = 'newer' | 'damaged' | 'elsewhere' | 'refused' | 'unwritten'

/** How long the editor has to stay up with work brought back, for that to count as sound. */
const sound = 5000

/**
 * Keeps the work on the device as it changes. `state` is it with the settings as they rest, and
 * absent while there is nothing to keep; `resting` is false while a change is still being made,
 * whose settings `latest` adds when the tab is left.
 */
export function useKeeping(session: Session, state: State | undefined, latest: () => State | undefined, restoring: boolean, unopened: boolean) {
  const { db, read } = session
  const [owner, setOwner] = useState(session.owner)
  /** What could not be read has been removed, which leaves the store free. */
  const [removed, setRemoved] = useState(false)
  const [unwritten, setUnwritten] = useState(false)
  const stopped = useRef(false)
  const keeper = useRef<ReturnType<typeof createKeeper>>(undefined)
  /** Counts the keepers, each of which is to be handed the work as it stands. */
  const [keepers, setKeepers] = useState(0)
  /** What of the kept work this tab could not make use of, and so leaves as it is. */
  const unread = read.kind === 'newer' || read.kind === 'damaged' ? read.kind : unopened ? 'damaged' : undefined
  const blocked = removed ? undefined : unread

  useEffect(() => {
    session.lost = () => setOwner(false)
    // It may have happened before anyone listened.
    if (!session.owner) setOwner(false)
    return () => void (session.lost = undefined)
  }, [session])

  useEffect(() => {
    if (!db || !owner || blocked) return
    // The photo that was read need not be written again while the store still has it.
    const work = read.kind === 'work' && session.holds === read.id ? read : undefined
    keeper.current = createKeeper(
      (entries, holds, closing) => (stopped.current ? Promise.resolve() : writeEntries(db, entries, holds, closing)),
      (error) => {
        if (error !== undefined) console.warn('The work could not be kept', error)
        setUnwritten(error !== undefined)
      },
      {
        holds: session.holds,
        held: (id) => void (session.holds = id),
        ...(work && { sent: { photo: { blob: work.work.photo, id: work.id }, picture: work.work.doc.picture?.file } }),
      },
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
    void takeOverSession(session).then(() => setOwner(session.owner))
  }, [session])

  /**
   * Removes the work that could not be read, after which this tab's is kept. Resolves to false,
   * with nothing removed, where the store has since come to hold something else.
   */
  const remove = useCallback(async () => {
    if (!db) return false
    const still = (entries: Entries) => {
      const now = readKept(entries)
      if (read.kind !== 'work') return now.kind === 'newer' || now.kind === 'damaged'
      return now.kind === 'damaged' || (now.kind === 'work' && now.id === read.id)
    }
    if (!(await clearIf(db, still))) return false
    await takeOverSession(session)
    session.holds = null
    setOwner(session.owner)
    setRemoved(true)
    return true
  }, [db, read, session])

  /** Removes what is kept and starts the editor anew. */
  const clear = useCallback(async () => {
    stopped.current = true
    try {
      // Another tab would go on writing beside a photo that is gone.
      await takeOverSession(session)
      await clearEntries(db ?? (await openStore()))
      forgetAttempts()
      location.reload()
    } catch (error) {
      stopped.current = false
      throw error
    }
  }, [db, session])

  const trouble: Trouble | undefined =
    blocked ?? (!db ? 'refused' : !owner ? 'elsewhere' : unwritten ? 'unwritten' : undefined)
  return { trouble, readable: db !== undefined, elsewhere: !owner, takeOver, remove, clear }
}
