import type { PostStep, Recipe } from '../engine'
import { registry } from '../effects'

/** The look or saved look the settings started from. */
export interface Source {
  kind: 'look' | 'preset'
  id: string
}

export interface Doc {
  recipe: Recipe
  source: Source
  /** How strong the effects are, in percent of `full`, their main settings as made. Absent means 100. */
  strength?: { value: number; full: Readonly<Record<string, number>> } | undefined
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
  | { type: 'strength'; value: number; transient?: boolean | undefined }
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

/** The setting that takes an effect from nothing to all of it. */
function mainParam(id: string) {
  const { params } = registry.post.find((effect) => effect.id === id)!
  const found = params.find((param) => ['amount', 'strength', 'intensity', 'opacity'].includes(param.id))
  return found as (typeof found & { type: 'number' }) | undefined
}

function scaled(step: PostStep, full: Readonly<Record<string, number>>, value: number): PostStep {
  const param = mainParam(step.id)
  if (!param || full[step.id] === undefined) return step
  const amount = Math.min(param.max, Math.max(param.min, (full[step.id]! * value) / 100))
  return { ...step, params: { ...step.params, [param.id]: amount } }
}

function withStrength(doc: Doc, value: number): Doc {
  const full =
    doc.strength?.full ??
    Object.fromEntries(
      doc.recipe.post.flatMap((step) => {
        const param = mainParam(step.id)
        return param ? [[step.id, step.params[param.id] as number]] : []
      }),
    )
  const post = doc.recipe.post.map((step) => scaled(step, full, value))
  return { ...doc, recipe: { ...doc.recipe, post }, strength: value === 100 ? undefined : { value, full } }
}

/** A change made by hand to the effects makes them the ones at 100 percent. */
function edited(doc: Doc, recipe: Recipe): Doc {
  const sameEffects = JSON.stringify(recipe.post) === JSON.stringify(doc.recipe.post)
  return { ...doc, recipe, strength: sameEffects ? doc.strength : undefined }
}

export function reduce(history: History, action: Action): History {
  switch (action.type) {
    case 'edit': {
      const { present } = history
      const next = change(history, edited(present, action.update(present.recipe)))
      return action.transient ? next : commit(next)
    }
    case 'strength': {
      const next = change(history, withStrength(history.present, action.value))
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
