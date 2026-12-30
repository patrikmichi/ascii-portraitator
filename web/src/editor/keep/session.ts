/** What this tab found on the device when it was opened, and what it knows of the store since. */
import { openStore, readEntries } from './db'
import { own } from './owner'
import { readKept, type Read } from './record'

export interface Session {
  /** Absent where the store cannot be read, which then is not written either. */
  db?: IDBDatabase | undefined
  read: Read | { kind: 'refused' }
  owner: boolean
  /**
   * The photo that the store holds as this tab last saw it, `null` for none. Nothing is written
   * where it holds another. Unknown once the user has said to write over whatever is there.
   */
  holds: string | null | undefined
  /** Set by whoever wants to know that another tab has taken over. */
  lost?: (() => void) | undefined
}

const lose = (session: Session) => () => {
  session.owner = false
  session.lost?.()
}

export async function openSession(): Promise<Session> {
  const session: Session = { read: { kind: 'refused' }, owner: true, holds: undefined }
  // Before the read, so that no other tab writes between it and what is made of it.
  session.owner = await own(lose(session))
  try {
    const db = await openStore()
    const read = readKept(await readEntries(db))
    Object.assign(session, { db, read })
    if (read.kind === 'work' || read.kind === 'none') session.holds = read.kind === 'work' ? read.id : null
  } catch (error) {
    console.warn('The kept work cannot be opened', error)
    if (error instanceof DOMException && error.name === 'VersionError') session.read = { kind: 'newer' }
  }
  return session
}

/** Makes this tab the one that keeps its work, over whatever the other has kept. */
export async function takeOver(session: Session): Promise<void> {
  // Asking again would take the lock from itself, and count as losing it.
  if (session.owner) return
  session.holds = undefined
  session.owner = await own(lose(session), true)
}
