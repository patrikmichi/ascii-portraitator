/** What this tab found on the device when it was opened. */
import { openStore, readEntries } from './db'
import { own } from './owner'
import { readKept, type Read } from './record'

export interface Session {
  /** Absent where the browser gives no storage. */
  db?: IDBDatabase | undefined
  read: Read | { kind: 'refused' }
  owner: boolean
  /** Set by whoever wants to know that another tab has taken over. */
  lost?: (() => void) | undefined
}

export async function openSession(): Promise<Session> {
  const session: Session = { read: { kind: 'refused' }, owner: true }
  session.owner = await own(() => {
    session.owner = false
    session.lost?.()
  })
  try {
    session.db = await openStore()
    session.read = readKept(await readEntries(session.db))
  } catch (error) {
    console.warn('The kept work cannot be opened', error)
    if (error instanceof DOMException && error.name === 'VersionError') session.read = { kind: 'newer' }
  }
  return session
}
