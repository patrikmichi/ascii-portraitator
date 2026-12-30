/** Writes the work as it changes: each part when it is another, and no more than that. */
import type { Mask } from '../../masking/types'
import type { Entries } from './db'
import { settingsEntry, type Work } from './record'

export type State = Omit<Work, 'photo'> & { photo: Blob }

/** What the store already has, by the objects it was written from. */
export interface Sent {
  photo?: { blob: Blob; id: string } | undefined
  mask?: Uint8Array | undefined
  picture?: Blob | undefined
  settings?: string | undefined
}

const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8)

export function createKeeper(write: (entries: Entries) => Promise<void>, told: (error: unknown) => void, sent: Sent = {}) {
  /** A photo is on its way. Settings must not be written for one that may not arrive. */
  let sending = false
  let next: State | undefined
  let failed = false

  /** `closing` writes at once and in full what could otherwise wait for a photo on its way. */
  function save(state: State, closing = false) {
    if (sending && !closing) {
      next = state
      return
    }
    next = undefined
    const entries: Entries = {}
    const photo = sent.photo?.blob === state.photo ? sent.photo : { blob: state.photo, id: newId() }
    const another = photo !== sent.photo
    if (another || sending) entries.photo = { id: photo.id, name: state.name, blob: state.photo }
    const mask: Mask | undefined = state.mask
    if (mask && (another || sending || mask.data !== sent.mask)) {
      entries.mask = { photo: photo.id, width: mask.width, height: mask.height, data: mask.data }
    } else if (another) entries.mask = undefined
    const picture = state.doc.picture
    if (picture && picture.file !== sent.picture) {
      entries.picture = { file: picture.file, tone: picture.tone, shape: picture.shape }
    } else if (!picture && (sent.picture || another)) entries.picture = undefined
    const settings = settingsEntry(state, photo.id)
    const text = JSON.stringify(settings)
    if (text !== sent.settings || another) entries.settings = settings
    if (!Object.keys(entries).length) return

    sent = { photo, mask: mask?.data ?? (another ? undefined : sent.mask), picture: picture?.file, settings: text }
    const carries = 'photo' in entries
    if (carries) sending = true
    write(entries).then(
      () => {
        if (failed) told(undefined)
        failed = false
        if (carries) arrived()
      },
      (error: unknown) => {
        // What did not arrive is written again with the next change.
        sent = {}
        failed = true
        told(error ?? new Error('The write was aborted.'))
        if (carries) arrived()
      },
    )
  }

  function arrived() {
    sending = false
    // Not after a failure, which would be tried again without end.
    if (next && !failed) save(next)
  }

  return { save }
}
