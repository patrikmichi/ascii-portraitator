import { createContext, useContext, useSyncExternalStore } from 'react'
import type { MergeMask, Recipe, Turn } from '../../engine'
import type { PictureProps } from '../background/BackgroundSettings'
import type { Tones } from '../background/contrast'
import type { Frame } from '../frame/crop'
import type { SectionProps } from '../inspector/context'
import type { Clock } from '../motion/clock'
import type { EditorPhoto } from '../photo'
import { branchName, type Branches, type Merge } from './branches'
import { changedStep, effectRecipe, mergeById } from './merges'
import type { Graph } from './graph'
import type { Join } from './rules'
import type { FlowStore } from './store'
import type { Preview } from './usePreviews'

/** What the nodes show, and what can be done from them. */
export interface Flow {
  branches: Branches
  /** The branches as the graph that is shown. */
  graph: Graph
  /** There is no photo yet. */
  disabled: boolean
  name: string | undefined
  /** The photo as the looks are shown on it. */
  small: EditorPhoto | undefined
  /** The photo as it is drawn and exported. */
  photo: EditorPhoto | undefined
  cutout: {
    on: boolean
    /** The photo carries its own transparency, which the switch does not change. */
    transparent: boolean
    /** There is a mask or transparency, which backgrounds need. */
    has: boolean
    /** There is a mask, which drawing behind the subject needs. */
    masked: boolean
    set(on: boolean): void
  }
  faces: number | undefined
  tones: Tones
  picture: PictureProps
  frame: Frame | undefined
  turn: Turn | undefined
  onFrame(frame: Frame | undefined): void
  onOpen(): void
  /** Absent while there is nothing to export. */
  onExport: (() => void) | undefined
  previews: ReadonlyMap<number, Preview>
  /** The canvas a branch's preview is shown on, which its frames are painted on. */
  attach(branch: number, canvas: HTMLCanvasElement): () => void
  /** Draws a branch's preview again after it failed. */
  retry(branch: number): void
  /** The time of the motion, which plays or stands. */
  clock: Clock
  /** Something was set moving by hand. */
  onStarted(): void
  /** Puts a ready-made motion on a branch, or without one stops it. */
  chooseMotion(branch: number, id: string | undefined): void
  /** The node that took another place in the chain than it was dropped at. */
  noted: string | undefined
  /** The look as made that a branch's settings go back to. */
  ownOf(branch: number): Recipe
  /** A change to one branch, which is then the selected one; without one, to what they share. */
  change(branch: number | undefined, update: (recipe: Recipe) => Recipe, transient?: boolean): void
  commit(): void
  /** Shows a branch in Studio, and one of its layers. */
  select(branch: number, layer?: number): void
  step(branch: number, effect: string, to: 'off' | 'on' | 'gone'): void
  /** `after` is the node it was dropped at. */
  addEffect(branch: number, effect: string, after?: string): void
  /** Puts another effect in the place of a node's. */
  replaceEffect(branch: number, effect: string, other: string): void
  addBranch(style: string): void
  addLayer(branch: number, style: string): void
  addText(branch: number): void
  /** `after` is the node it was dropped at. */
  addMergeEffect(merge: number, effect: string, after?: string): void
  /** Gives a merge a mask and moves to its node. */
  addMask(merge: number, mask: MergeMask): void
  /** Lays the picture of `second` over that of `first`. */
  combine(first: number, second: number): void
  /** A change to the merges. */
  merge(update: (branches: Branches) => Branches, transient?: boolean): void
  /** Shows the picture of a merge in Studio. */
  show(output: number): void
  /** Exports what one node draws. */
  exportNode(node: number): void
  join(join: Join): void
  remove(node: string): void
}

export const FlowContext = createContext<Flow | undefined>(undefined)

export const useFlow = (): Flow => useContext(FlowContext)!

export const FlowStoreContext = createContext<FlowStore | undefined>(undefined)

/** The flow as it is now, for a menu, which offers what every branch has room for. */
export function useLiveFlow(): Flow {
  const store = useContext(FlowStoreContext)!
  return useSyncExternalStore(store.subscribe, store.get)
}

/** The recipe of a branch, and its name. */
export function useBranch(branch: number, flow = useFlow()) {
  const at = flow.branches.list.findIndex((each) => each.id === branch)
  const { recipe, bypassed } = flow.branches.list[at]!
  return { flow, recipe, bypassed, name: branchName(at) }
}

/** What the settings components take, for one branch or for what all share. */
export function sectionProps(flow: Flow, recipe: Recipe, branch: number | undefined): SectionProps {
  return {
    recipe,
    bypassed: flow.branches.list.find((each) => each.id === branch)?.bypassed,
    cutout: flow.cutout.has,
    disabled: flow.disabled,
    change: (update, transient) => flow.change(branch, update, transient),
    commit: flow.commit,
  }
}

/** What the settings of a merge's effect take. */
export function mergeSectionProps(flow: Flow, merge: Merge, effect: string): SectionProps {
  const step = (recipe: Recipe) => recipe.post.find(({ id }) => id === effect)!
  return {
    recipe: effectRecipe(flow.branches, merge),
    cutout: flow.cutout.has,
    disabled: flow.disabled,
    change: (update, transient) =>
      flow.merge((now) => changedStep(now, merge.id, step(update(effectRecipe(now, mergeById(now, merge.id)!)))), transient),
    commit: flow.commit,
  }
}
