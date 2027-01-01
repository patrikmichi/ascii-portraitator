/** Writes the work as it changes: each part when it is another, and no more than that. */
import type { Mask } from '../../masking/types'
import { pictureOf } from '../background/picture'
import type { Entries } from './db'
import { settingsEntry, type Work } from './record'

export type State = Omit<Work, 'photo' | 'pictures'> & {
  photo: Blob
  /** The pixels of the pictures that the document's image nodes name. */
  pictures?: Readonly<Record<string, object>> | undefined
}

/** What the store already has, by the objects it was written from. */
export interface Sent {
  photo?: { blob: Blob; id: string } | undefined
  mask?: Uint8Array | undefined
  picture?: Blob | undefined
  /** The names of the pictures. */
  pictures?: string | undefined
  settings?: string | undefined
}

const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8)

/** `closing` asks for a write that is on its way at once; `holds` is the photo the store should have. */
export type Write = (entries: Entries, holds: string | null | undefined, closing: boolean) => Promise<void>

/** What the keeper starts from: `held` is told of each photo that has arrived. */
export interface Start {
  sent?: Sent
  holds?: string | null | undefined
  held?(id: string): void
}

export function createKeeper(write: Write, told: (error: unknown) => void, start: Start = {}) {
  let { sent = {}, holds } = start
  /** What is on its way and has not been said to arrive. */
  let unconfirmed: Entries = {}
  let writes = 0
  /** Those of them that carry more than settings, which must not arrive for what may not. */
  let carrying = 0
  let next: State | undefined
  let failed = false

  /** `closing` writes at once, and in full, what could otherwise wait or not arrive. */
  function save(state: State, closing = false) {
    // One that closes is not checked against what the store holds, which may be another tab's by now.
    if (closing && failed) return
    if (carrying && !closing) {
      next = state
      return
    }
    next = undefined
    let entries: Entries = {}
    const photo = sent.photo?.blob === state.photo ? sent.photo : { blob: state.photo, id: newId() }
    const another = photo !== sent.photo
    if (another) entries.photo = { id: photo.id, name: state.name, blob: state.photo }
    const mask: Mask | undefined = state.mask
    if (mask && (another || mask.data !== sent.mask)) {
      entries.mask = { photo: photo.id, width: mask.width, height: mask.height, data: mask.data }
    } else if (!mask && (another || sent.mask)) entries.mask = undefined
    const picture = state.doc.picture
    if (picture && picture.file !== sent.picture) {
      entries.picture = { file: picture.file, tone: picture.tone, shape: picture.shape }
    } else if (!picture && (another || sent.picture)) entries.picture = undefined
    const pictures = Object.entries(state.pictures ?? {}).flatMap(([name, pixels]) => {
      const held = pictureOf(pixels)
      return held ? [[name, { file: held.file, tone: held.tone, shape: held.shape }] as const] : []
    })
    const names = pictures.length ? pictures.map(([name]) => name).join() : undefined
    // Another photo writes them in any case, so that none of the work before it stays.
    if (names !== sent.pictures || another) entries.pictures = names === undefined ? undefined : Object.fromEntries(pictures)
    const settings = settingsEntry(state, photo.id)
    const text = JSON.stringify(settings)
    if (another || text !== sent.settings) entries.settings = settings
    if (closing) entries = { ...unconfirmed, ...entries }
    if (!Object.keys(entries).length) return

    sent = { photo, mask: mask?.data, picture: picture?.file, pictures: names, settings: text }
    unconfirmed = { ...unconfirmed, ...entries }
    const carries = Boolean(entries.photo || entries.mask || entries.picture || entries.pictures)
    const id = (entries.photo as { id: string } | undefined)?.id
    writes++
    if (carries) carrying++
    const settle = () => {
      if (!--writes) unconfirmed = {}
      // What waited is written now, but not after a failure, which would be tried without end.
      if (carries && !--carrying && next && !failed) save(next)
    }
    write(entries, holds, closing).then(
      () => {
        if (id) {
          holds = id
          start.held?.(id)
        }
        if (failed) told(undefined)
        failed = false
        settle()
      },
      (error: unknown) => {
        // What did not arrive is written again with the next change.
        sent = {}
        failed = true
        told(error ?? new Error('The write was aborted.'))
        settle()
      },
    )
  }

  return { save }
}
