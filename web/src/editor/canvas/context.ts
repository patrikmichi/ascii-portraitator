import { createContext } from 'react'
import type { PreviewStore } from './previewStore'

/** What a card can ask for. */
export interface CardActions {
  wirePhoto(id: string): void
  exportNode(id: string): void
  duplicate(id: string): void
  copy(id: string): void
  remove(id: string): void
  show(id: string): void
  edit(id: string): void
  /** Switches an effect off, or on again. */
  toggle(id: string): void
  openPhoto(): void
}

/** A photo that has no cutout of its person, and can have one. */
export interface Uncut {
  /** Whether it is being cut out now. */
  running: boolean
  /** Cuts it out; absent while it runs and where no person was found. */
  start?: (() => void) | undefined
}

export interface Cards {
  previews: PreviewStore
  retry(id: string): void
  /** The box that previews are shown in, which keeps its size while they are drawn. */
  box: { width: number; height: number }
  actions: CardActions
  disabled: boolean
  uncut?: Uncut | undefined
}

export const CardContext = createContext<Cards | undefined>(undefined)
