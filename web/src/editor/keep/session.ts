/** What this tab found on the device when it was opened, and what it knows of the store since. */
import { decodePicture, type Picture } from '../background/picture'
import { failures, trying } from './attempts'
import { openStore, readEntries, type Entries } from './db'
import { own } from './owner'
import { readKept, type Read } from './record'

export interface Session {
  /** Absent where the store cannot be read, which then is not written either. */
  db?: IDBDatabase | undefined
  read: Read | { kind: 'refused' }
  /** The kept work's pictures for its image nodes, decoded where they can be. */
  pictures?: Record<string, ImageData | Picture> | undefined
  /** Set where bringing the work back has failed twice, so that it is not tried again unasked. */
  stuck?: boolean | undefined
  owner: boolean
  /**
   * The photo that the store holds as this tab last saw it, `null` for none. Nothing is written
   * where it holds another. Unknown once the user has said to write over whatever is there.
   */
  holds: string | null | undefined
  /** The settings and photo as they were read, to tell whether the store still has just those. */
  seen?: string | undefined
  /** Set by whoever wants to know that another tab has taken over. */
  lost?: (() => void) | undefined
}

export const stamp = (entries: Entries) =>
  JSON.stringify([entries.settings, (entries.photo as { id?: unknown } | undefined)?.id])

const lose = (session: Session) => () => {
  session.owner = false
  session.lost?.()
}

/** One that cannot be opened stays as its file, and its node then says so. */
async function decoded(pictures: Record<string, Picture> = {}) {
  const held: Record<string, ImageData | Picture> = {}
  // One after another: each takes a worker and the pixels of a photo.
  for (const [name, picture] of Object.entries(pictures)) {
    held[name] = await decodePicture(picture.file, picture).catch((error: unknown) => (console.warn('A kept picture cannot be opened', error), picture))
  }
  return held
}

export async function openSession(): Promise<Session> {
  const session: Session = { read: { kind: 'refused' }, owner: true, holds: undefined }
  // Before the read, so that no other tab writes between it and what is made of it.
  session.owner = await own(lose(session))
  try {
    const db = await openStore()
    const entries = await readEntries(db)
    const read = readKept(entries)
    if (read.kind === 'work') {
      session.stuck = failures() >= 2
      if (!session.stuck) {
        // Counted before the first decode, which is where a tab can die.
        trying()
        session.pictures = await decoded(read.work.pictures)
      }
    }
    Object.assign(session, { db, read, seen: stamp(entries) })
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
