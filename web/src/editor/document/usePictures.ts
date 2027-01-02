/** The user's pictures that image nodes name: all of them as their files, and decoded only those drawn. */
import { useEffect, useRef, useState } from 'react'
import { decodePicture, pictureOf, unopened, type Picture } from '../background/picture'
import type { Doc } from '../history'
import { drawable, picturesOf } from './pictures'

type Held = ImageData | Picture

const filesOf = (held: Readonly<Record<string, Held>>) => Object.fromEntries(Object.entries(held).map(([name, each]) => [name, pictureOf(each)!]))

/** The pixels of a picture, or the picture itself marked as one whose file cannot be opened. */
const opened = (picture: Picture): Promise<Held> =>
  decodePicture(picture.file, picture).catch((error: unknown) => (console.warn('A picture cannot be opened', error), unopened(picture.file)))

/** Each picture of `held` as its pixels where it can be, for a file that is written now. */
export async function decodedPictures(held: Readonly<Record<string, Picture>>): Promise<Record<string, Held>> {
  const all: Record<string, Held> = {}
  // One after another: each takes a worker and the pixels of a photo.
  for (const [name, picture] of Object.entries(held)) all[name] = await opened(picture)
  return all
}

const decodedOf = (held: Readonly<Record<string, Held>>) => new Map(Object.values(held).map((each) => [pictureOf(each)!, each]))

/** The value of the first render that said what this one says. */
function useSame<T>(value: T, same: (a: T, b: T) => boolean): T {
  const [held, setHeld] = useState(value)
  if (held === value || same(held, value)) return held
  setHeld(() => value)
  return value
}

/** `initial` are those the visit starts with, decoded already. */
export function usePictures(initial: Readonly<Record<string, Held>>, present: Doc) {
  const [library, setLibrary] = useState(() => filesOf(initial))
  const [decoded, setDecoded] = useState(() => decodedOf(initial))
  const named = picturesOf([present], library)
  const names = Object.keys(named).join()

  const busy = useRef(false)
  /** What is named now, which a decode that took long is no longer for. */
  const wanted = useRef<ReadonlySet<Picture>>(new Set())
  useEffect(() => void (wanted.current = new Set(Object.values(named))), [named])
  // One at a time, as each takes a worker and the pixels of a photo.
  useEffect(() => {
    if (busy.current) return
    const next = Object.values(named).find((picture) => !decoded.has(picture))
    if (!next) return
    busy.current = true
    void opened(next).then((result) => {
      busy.current = false
      const still = wanted.current.has(next)
      // A new map also where the pixels are not kept, so that the next one is decoded.
      setDecoded((now) => (still ? new Map(now).set(next, result) : new Map(now)))
    })
  }, [named, decoded])

  // What the picture no longer names is let go; undo decodes it again from its file.
  useEffect(() => {
    const still = new Set(Object.values(named))
    setDecoded((now) => ([...now.keys()].every((each) => still.has(each)) ? now : new Map([...now].filter(([each]) => still.has(each)))))
  }, [names])

  const held = Object.fromEntries(Object.entries(named).flatMap(([name, picture]) => (decoded.has(picture) ? [[name, decoded.get(picture)!]] : [])))
  const [pixels, marked] = drawable<ImageData>(held)
  // The same object for the same pictures, so that nothing is drawn again for another document.
  const drawn = useSame(pixels, (a, b) => Object.keys(a).join() === Object.keys(b).join() && Object.keys(a).every((name) => a[name] === b[name]))
  const unread = useSame(marked, (a, b) => [...a].join() === [...b].join())

  /** Takes pictures that come decoded, as a chosen one and those of a project do. */
  const take = (more: Readonly<Record<string, Held>>) => {
    const files = filesOf(more)
    // A project opened again brings other files under the same names.
    const replaced = new Set(Object.keys(files).map((name) => library[name]))
    setDecoded((now) => new Map([...[...now].filter(([file]) => !replaced.has(file)), ...decodedOf(more)]))
    setLibrary((now) => ({ ...now, ...files }))
  }

  return {
    library,
    drawn,
    unread,
    /** The names of those still being decoded. */
    undecoded: useSame(new Set(Object.keys(named).filter((name) => !decoded.has(named[name]!))), (a, b) => [...a].join() === [...b].join()),
    take,
    keep: (docs: readonly Doc[]) => setLibrary((now) => picturesOf(docs, now)),
  }
}
