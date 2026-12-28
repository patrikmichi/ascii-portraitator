import type { Doc } from '../history'

/** The settings of a project, held until its photo is shown. */
export interface Arrival {
  image: ImageData
  doc: Doc
}

/** The settings that came with this photo. They are handed over once, and the photo is not held on to. */
export function arrived(held: { current: Arrival | undefined }, image: ImageData | undefined): Doc | undefined {
  const arrival = held.current
  held.current = undefined
  return arrival && arrival.image === image ? arrival.doc : undefined
}
