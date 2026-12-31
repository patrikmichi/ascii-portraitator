import { createContext } from 'react'

/** Which effect's handles are on the picture, chosen in the panel. */
export interface GuideControl {
  shown: string | undefined
  show(id: string): void
  /** Its handles take the place of others, unless they are all hidden. */
  aim(id: string): void
  hide(): void
}

export const GuideContext = createContext<GuideControl | undefined>(undefined)
