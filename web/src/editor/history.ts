import { isMerged, maxTexts, type AnyRecipe, type PostStep, type Recipe, type Text, type Turn } from '../engine'
import { parseRecipe, registry } from '../effects'
import type { Picture } from './background/picture'
import type { Stroke } from './cutout/mask'
import { applied, changed, select, selectedBranch, single, type Branches } from './flow/branches'
import { branchesFrom, mergeById, showOutput, shownOutput } from './flow/merges'
import type { Frame } from './frame/crop'
import { colorFilterId, withoutStep, withStep } from './inspector/steps'
import { keepingMotion, motionless } from './motion/recipe'
import { keepingTexts, textsOf } from './text/texts'

/** The look, saved look or opened file the settings started from. */
export interface Source {
  kind: 'look' | 'preset' | 'opened'
  id: string
  /** What was opened from a link or a file, which no list holds: its name and settings as they came. */
  opened?: { name: string; recipe: Recipe } | undefined
}

export interface Doc {
  recipe: Recipe
  source: Source
  /** How strong the effects are, in percent of `full`, their main settings as made. Absent means 100. */
  strength?: { value: number; full: Readonly<Record<string, number>> } | undefined
  /** What was brushed over the cutout of the open photo. */
  strokes?: readonly Stroke[] | undefined
  /** The part of the open photo to draw, all of it when absent. */
  frame?: Frame | undefined
  /** How the open photo is set upright before it is cropped. */
  turn?: Turn | undefined
  /** The user's own background picture, which no recipe holds. */
  picture?: Picture | undefined
  /** The effects switched off without being forgotten, which the recipe does not hold. */
  bypassed?: readonly PostStep[] | undefined
  /**
   * The looks tried side by side, once there was more than the settings above, which are those
   * of the selected one.
   */
  branches?: Branches | undefined
  /** The step to these settings switched the cutout on, which its undo takes back. */
  turnsCutoutOn?: boolean | undefined
}

export interface History {
  past: readonly Doc[]
  present: Doc
  future: readonly Doc[]
  /** What the settings were before a change that is still being made, such as a slider drag. */
  before?: Doc | undefined
  /** The crop is being set. It is the change still being made, until it is kept or given up. */
  cropping?: boolean | undefined
  /** How undo or redo wants the cutout switch, which is kept outside the history. A new object each time. */
  cutout?: { on: boolean } | undefined
}

export type Action =
  /** `transient` changes are shown at once and become one step at the next `commit`. */
  | { type: 'edit'; update(recipe: Recipe): Recipe; transient?: boolean | undefined }
  /** `keepsMotion` for a picked look, which leaves the motion on where it brings none. */
  | { type: 'apply'; doc: Doc; keepsMotion?: boolean }
  | { type: 'strength'; value: number; transient?: boolean | undefined }
  | { type: 'stroke'; stroke: Stroke }
  /** Forgets what was brushed, for good: another mask has replaced the one it was brushed on. */
  | { type: 'unbrush' }
  /** Takes back what was brushed, as a step of its own. */
  | { type: 'erase'; turnsCutoutOn?: boolean | undefined }
  /** The look as made: no strength of the effects, nothing brushed and nothing framed. */
  | { type: 'reset'; recipe: Recipe; turnsCutoutOn?: boolean | undefined }
  | { type: 'frame'; frame: Frame | undefined; transient?: boolean | undefined }
  /** The photo turned or straightened, with the crop that goes with it. */
  | { type: 'turn'; turn: Turn | undefined; frame: Frame | undefined; transient?: boolean | undefined }
  | { type: 'picture'; picture: Picture | undefined }
  /** Shows another branch, which is no step. */
  | { type: 'select'; id: number }
  /** Adds, removes or merges branches. */
  | { type: 'branches'; update(branches: Branches): Branches; transient?: boolean | undefined }
  /** Shows another output of merged branches, which is no step. */
  | { type: 'output'; id: number }
  /** Switches an effect off so that it can come back, switches it on as it was or as made, or takes it away. */
  | { type: 'step'; id: string; to: 'off' | 'on' | 'gone' }
  /** Another photo: what was brushed, turned and framed belonged to the one before. A project brings its own settings. */
  | { type: 'photo'; doc?: Doc | undefined }
  | { type: 'commit' }
  /** Starts setting the crop. Every other change but `frame` keeps it first, as a step of its own. */
  | { type: 'crop' }
  | { type: 'cropped' }
  /** Gives up the change that is still being made. */
  | { type: 'cancel' }
  | { type: 'undo' }
  | { type: 'redo' }

const limit = 200

/** A picked picture as a document: one recipe, or the branches and merges it was made of. */
export function pictureDoc(picture: AnyRecipe, source: (look: Recipe) => Source): Doc {
  if (!isMerged(picture)) return { recipe: picture, source: source(picture) }
  const branches = branchesFrom(picture, source)
  const { recipe, source: from } = selectedBranch(branches)
  return { recipe, source: from, branches }
}

/** A saved look as a document. Of a merged one, each branch holds its look to go back to. */
export const presetDoc = ({ id, name, recipe: picture }: { id: string; name: string; recipe: AnyRecipe }): Doc =>
  pictureDoc(picture, (recipe) => ({ kind: 'preset', id, ...(isMerged(picture) && { opened: { name, recipe } }) }))

/** The branches a picture is made of, the one on top first. */
function sidesOf(branches: Branches, id: number): number[] {
  const merge = mergeById(branches, id)
  return merge ? [...new Set([...sidesOf(branches, merge.inputs[1]), ...sidesOf(branches, merge.inputs[0])])] : [id]
}

/**
 * What a merged look without texts of its own takes over from the picture that was shown: the
 * texts of every side of it, as many as one look holds. Those on top are kept first, and they are
 * listed last, so that what lay on top is still drawn over the rest.
 */
function takenTexts(doc: Doc, now: Doc): { texts: Text[]; left: number } {
  if (!doc.branches || doc.branches.list.some(({ recipe }) => recipe.texts)) return { texts: [], left: 0 }
  const shown = now.branches
    ? sidesOf(now.branches, shownOutput(now.branches)).map((id) => now.branches!.list.find((branch) => branch.id === id)!.recipe)
    : [now.recipe]
  let texts: Text[] = []
  let left = 0
  for (const recipe of shown) {
    const own = textsOf(recipe)
    const room = Math.min(own.length, maxTexts - texts.length)
    texts = [...own.slice(own.length - room), ...texts]
    left += own.length - room
  }
  return { texts, left }
}

/** How many texts of the shown picture applying `doc` would leave out. */
export const textsLeftOut = (doc: Doc, now: Doc): number => takenTexts(doc, now).left

/** Puts the texts taken over onto the topmost side, which is selected so that they can be edited. */
function keepingBranchTexts(doc: Doc, now: Doc): Doc {
  const { texts } = takenTexts(doc, now)
  if (!texts.length) return doc
  const branches = doc.branches!
  const [top] = sidesOf(branches, shownOutput(branches))
  const list = branches.list.map((branch) => (branch.id === top ? { ...branch, recipe: { ...branch.recipe, texts } } : branch))
  return showing(doc, { ...branches, list, selected: top! })
}

export const openedDoc = (name: string, picture: AnyRecipe, frame?: Frame, turn?: Turn, own?: Picture): Doc => ({
  ...pictureDoc(picture, (recipe) => ({ kind: 'opened', id: '', opened: { name, recipe } })),
  frame,
  turn,
  picture: own,
})

/** The document showing the selected one of these branches. */
export function showing(doc: Doc, branches: Branches): Doc {
  const { recipe, source, strength, bypassed } = selectedBranch(branches)
  return { ...doc, recipe, source, strength, bypassed, branches }
}

/** Keeps the selected branch what the document shows, and no effect both on and off. */
function branched(doc: Doc): Doc {
  const off = doc.bypassed?.filter(({ id }) => !doc.recipe.post.some((step) => step.id === id))
  const own = doc.bypassed ? { ...doc, bypassed: off!.length ? off : undefined } : doc
  return own.branches ? { ...own, branches: changed(own.branches, own) } : own
}

export const start = (doc: Doc): History => ({ past: [], present: doc, future: [] })

/** The settings without a change that is still being made. */
export const committed = (history: History): Doc => history.before ?? history.present

const compared = ({ recipe, frame, turn, bypassed, branches }: Doc) => [
  recipe,
  frame,
  turn,
  bypassed,
  branches?.list.map((branch) => [branch.recipe, branch.bypassed]),
  branches?.merges,
]

const same = (one: Doc, other: Doc) =>
  one.strokes === other.strokes &&
  one.picture === other.picture &&
  JSON.stringify(compared(one)) === JSON.stringify(compared(other))

/** Without what was made for one photo or mask, in every step, and without the steps that are then no steps. */
function forget(history: History, bare: (doc: Doc) => Doc): History {
  const present = bare(history.present)
  const before = history.before && bare(history.before)
  const distinct = (docs: readonly Doc[]) =>
    docs.map(bare).filter((doc, i, all) => {
      const next = all[i + 1] ?? before ?? present
      return doc.turnsCutoutOn || next.turnsCutoutOn || !same(doc, next)
    })
  const future = distinct(history.future.toReversed()).toReversed()
  return { ...history, past: distinct(history.past), present, before, future }
}

function commit(history: History): History {
  const { before, present, past } = history
  if (!before) return history
  if (!present.turnsCutoutOn && same(before, present)) {
    // A change that came to nothing leaves the step before it as it was.
    return { ...history, present: before.turnsCutoutOn ? { ...present, turnsCutoutOn: true } : present, before: undefined }
  }
  return { past: [...past, before].slice(-limit), present, future: [] }
}

const change = (history: History, { turnsCutoutOn: _, ...present }: Doc): History => ({
  ...history,
  present: branched(present),
  before: history.before ?? history.present,
})

/** One step of its own, which may switch the cutout on as well. */
function step(history: History, present: Doc, turnsCutoutOn: boolean | undefined): History {
  const next = change(history, present)
  return commit(turnsCutoutOn ? { ...next, present: { ...next.present, turnsCutoutOn } } : next)
}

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

function switched(doc: Doc, id: string, to: 'off' | 'on' | 'gone'): Doc {
  const off = doc.bypassed ?? []
  const kept = off.filter((step) => step.id !== id)
  const on = doc.recipe.post.find((step) => step.id === id)
  const back = off.find((step) => step.id === id)
  if (to === 'off') return on ? { ...edited(doc, withoutStep(doc.recipe, id)), bypassed: [...kept, on] } : doc
  if (to === 'on') {
    if (on) return doc
    const step = back ?? parseRecipe({ ...doc.recipe, post: [{ id }] }).post[0]!
    return { ...edited(doc, withStep(doc.recipe, step)), bypassed: kept }
  }
  return { ...(on ? edited(doc, withoutStep(doc.recipe, id)) : doc), bypassed: kept }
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
  // A speed changes how an effect moves, not how strong it is.
  const effects = (of: Recipe) => JSON.stringify(motionless(of).post.filter((step) => step.id !== colorFilterId))
  const sameEffects = effects(recipe) === effects(doc.recipe)
  return { ...doc, recipe, strength: sameEffects ? doc.strength : undefined }
}

const place = (doc: Doc, action: Extract<Action, { type: 'frame' | 'turn' }>): Doc => ({
  ...doc,
  frame: action.frame,
  ...(action.type === 'turn' && { turn: action.turn }),
})

export function reduce(history: History, action: Action): History {
  // A new mask arrives by itself, and ends nothing the user is doing.
  if (action.type === 'unbrush') return forget(history, (doc) => ({ ...doc, strokes: undefined }))
  if (history.cropping) {
    if (action.type === 'frame' || action.type === 'turn') return change(history, place(history.present, action))
    // Cropping is ended by its own buttons, not by a slider that lets go.
    if (action.type === 'commit' || action.type === 'crop') return history
    if (action.type === 'cancel') return reduce({ ...history, cropping: undefined }, action)
    const kept = commit({ ...history, cropping: undefined })
    return action.type === 'cropped' ? kept : reduce(kept, action)
  }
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
    case 'apply': {
      const { strokes, frame, turn, picture, branches, recipe: now } = history.present
      // A merged picture comes with branches of its own, which take the place of all there were.
      if (action.doc.branches) {
        const doc = keepingBranchTexts({ ...action.doc, strokes, frame, turn, picture }, history.present)
        return commit(change(commit(history), doc))
      }
      const recipe = keepingTexts(action.doc.recipe, now)
      const doc = { ...action.doc, recipe: action.keepsMotion ? keepingMotion(recipe, now) : recipe, strokes, frame, turn, picture }
      return commit(change(commit(history), branches ? showing(doc, applied(branches, doc)) : doc))
    }
    case 'select': {
      const { branches } = history.present
      if (!branches || branches.selected === action.id) return history
      const done = commit(history)
      const next = select(done.present.branches!, action.id)
      return next === done.present.branches ? done : { ...done, present: showing(done.present, next) }
    }
    case 'branches': {
      const done = action.transient ? history : commit(history)
      const now = done.present.branches ?? single(done.present)
      const next = action.update(now)
      if (next === now) return done
      const made = change(done, showing(done.present, next))
      return action.transient ? made : commit(made)
    }
    case 'output': {
      const done = commit(history)
      const { branches } = done.present
      const next = branches && showOutput(branches, action.id)
      return !next || next === branches ? done : { ...done, present: showing(done.present, next) }
    }
    case 'step': {
      const done = commit(history)
      return commit(change(done, switched(done.present, action.id, action.to)))
    }
    case 'stroke': {
      const done = commit(history)
      const strokes = [...(done.present.strokes ?? []), action.stroke]
      return commit(change(done, { ...done.present, strokes }))
    }
    case 'erase': {
      const done = commit(history)
      return step(done, { ...done.present, strokes: undefined }, action.turnsCutoutOn)
    }
    case 'reset': {
      const done = commit(history)
      const { source, branches } = done.present
      return step(done, { recipe: action.recipe, source, branches }, action.turnsCutoutOn)
    }
    case 'frame':
    case 'turn': {
      const next = change(history, place(history.present, action))
      return action.transient ? next : commit(next)
    }
    case 'picture': {
      const done = commit(history)
      return commit(change(done, { ...done.present, picture: action.picture }))
    }
    case 'photo': {
      if (action.doc) return start(action.doc)
      // The background picture is the user's own, and stays for the next photo.
      return forget(commit(history), (doc) => ({ ...doc, strokes: undefined, frame: undefined, turn: undefined }))
    }
    case 'commit':
    case 'cropped':
      return commit(history)
    case 'crop':
      return { ...commit(history), cropping: true }
    case 'cancel':
      return history.before ? { ...history, present: history.before, before: undefined } : history
    case 'undo': {
      const done = commit(history)
      const last = done.past.at(-1)
      if (!last) return done
      const undone = { past: done.past.slice(0, -1), present: last, future: [done.present, ...done.future] }
      return done.present.turnsCutoutOn ? { ...undone, cutout: { on: false } } : undone
    }
    case 'redo': {
      const done = commit(history)
      const [next, ...rest] = done.future
      if (!next) return done
      const redone = { past: [...done.past, done.present], present: next, future: rest }
      return next.turnsCutoutOn ? { ...redone, cutout: { on: true } } : redone
    }
  }
}
