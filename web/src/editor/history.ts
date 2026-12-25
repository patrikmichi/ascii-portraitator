import type { Recipe } from '../engine'

/** The gallery entry the settings started from. */
export interface Source {
  kind: 'look' | 'style' | 'preset'
  id: string
}

export interface Doc {
  recipe: Recipe
  source: Source
}

export interface History {
  past: readonly Doc[]
  present: Doc
  future: readonly Doc[]
  /** What the settings were before a change that is still being made, such as a slider drag. */
  before?: Doc | undefined
}

export type Action =
  /** `transient` changes are shown at once and become one step at the next `commit`. */
  | { type: 'edit'; update(recipe: Recipe): Recipe; transient?: boolean | undefined }
  | { type: 'apply'; doc: Doc }
  | { type: 'commit' }
  | { type: 'undo' }
  | { type: 'redo' }

const limit = 200

export const start = (doc: Doc): History => ({ past: [], present: doc, future: [] })

/** The settings without a change that is still being made. */
export const committed = (history: History): Doc => history.before ?? history.present

function commit(history: History): History {
  const { before, present, past } = history
  if (!before) return history
  if (JSON.stringify(before.recipe) === JSON.stringify(present.recipe)) {
    return { ...history, before: undefined }
  }
  return { past: [...past, before].slice(-limit), present, future: [] }
}

const change = (history: History, present: Doc): History => ({
  ...history,
  present,
  before: history.before ?? history.present,
})

export function reduce(history: History, action: Action): History {
  switch (action.type) {
    case 'edit': {
      const { present } = history
      const next = change(history, { ...present, recipe: action.update(present.recipe) })
      return action.transient ? next : commit(next)
    }
    case 'apply':
      return commit(change(commit(history), action.doc))
    case 'commit':
      return commit(history)
    case 'undo': {
      const done = commit(history)
      const last = done.past.at(-1)
      return last
        ? { past: done.past.slice(0, -1), present: last, future: [done.present, ...done.future] }
        : done
    }
    case 'redo': {
      const done = commit(history)
      const [next, ...rest] = done.future
      return next ? { past: [...done.past, done.present], present: next, future: rest } : done
    }
  }
}
