/**
 * Merges of the branches' finished pictures. A node of the graph is then a branch or a merge, known
 * by one number, and an output is each node that no merge takes. What an output draws is a merged
 * picture of the recipe format.
 */
import { parsePicture, parseRecipe } from '../../effects'
import { maxMerges, secondsIn, type AnyRecipe, type Blend, type MergedRecipe, type MergeMask, type PostStep, type Recipe } from '../../engine'
import { ordered } from '../inspector/steps'
import type { Branches, Merge } from './branches'

export const mergeName = (index: number): string => `Merge ${index + 1}`

export const mergeById = ({ merges = [] }: Branches, id: number): Merge | undefined => merges.find((merge) => merge.id === id)

/** Every node's number, the branches first. */
export const nodeIds = ({ list, merges = [] }: Branches): number[] => [...list, ...merges].map(({ id }) => id)

/** A node and everything it takes in, each after what goes into it. */
export function treeOf(branches: Branches, id: number): number[] {
  const seen = new Set<number>()
  const visit = (node: number) => {
    if (seen.has(node)) return
    for (const input of mergeById(branches, node)?.inputs ?? []) visit(input)
    seen.add(node)
  }
  visit(id)
  return [...seen]
}

/** The branches a node draws, the one below first. */
export const leavesOf = (branches: Branches, id: number): number[] => treeOf(branches, id).filter((node) => !mergeById(branches, node))

/** The nodes no merge takes, from the top: each is a picture of its own. */
export function outputs(branches: Branches): number[] {
  const taken = new Set((branches.merges ?? []).flatMap(({ inputs }) => inputs))
  const lane = (id: number) => Math.min(...leavesOf(branches, id).map((leaf) => branches.list.findIndex((branch) => branch.id === leaf)))
  return nodeIds(branches)
    .filter((id) => !taken.has(id))
    .sort((a, b) => lane(a) - lane(b))
}

/** The output Studio shows: the one asked for, as long as the selected branch is part of it. */
export function shownOutput(branches: Branches): number {
  const holding = outputs(branches).filter((id) => leavesOf(branches, id).includes(branches.selected))
  return holding.find((id) => id === branches.output) ?? holding[0]!
}

/** Shows an output, with one of its branches selected. */
export function showOutput(branches: Branches, output: number): Branches {
  if (!outputs(branches).includes(output)) return branches
  const leaves = leavesOf(branches, output)
  const selected = leaves.includes(branches.selected) ? branches.selected : leaves[0]!
  return shownOutput(branches) === output && selected === branches.selected ? branches : { ...branches, selected, output }
}

function compose(branches: Branches, id: number): AnyRecipe {
  const own = (leaf: number) => branches.list.find((branch) => branch.id === leaf)!.recipe
  const first = own(leavesOf(branches, id)[0]!)
  return parsePicture({
    version: 2,
    adjust: first.adjust,
    faceDetail: first.faceDetail,
    seconds: secondsIn(first),
    nodes: treeOf(branches, id).map((node) => {
      const merge = mergeById(branches, node)
      if (merge) {
        const { inputs, blend, opacity, mask, post, seed } = merge
        return { id: String(node), type: 'merge', inputs: inputs.map(String), blend, opacity, ...(mask && { mask }), post, seed }
      }
      const { version: _, adjust: __, faceDetail: ___, motion, ...fields } = own(node)
      return { id: String(node), type: 'look', ...fields, ...(motion?.effects.length && { motion: { effects: motion.effects } }) }
    }),
  })
}

/** What each node's picture was last composed of. */
const composed = new Map<number, { parts: readonly unknown[]; picture: AnyRecipe }>()

/** What a node draws, the same object for as long as nothing of it changes. */
export function pictureOf(branches: Branches, id: number): AnyRecipe {
  const own = (node: number) => branches.list.find((branch) => branch.id === node)?.recipe
  if (!mergeById(branches, id)) return own(id)!
  const parts = treeOf(branches, id).flatMap((node) => [node, mergeById(branches, node) ?? own(node)])
  const last = composed.get(id)
  if (last?.parts.length === parts.length && parts.every((each, i) => each === last.parts[i])) return last.picture
  const picture = compose(branches, id)
  composed.set(id, { parts, picture })
  return picture
}

/** The picture of the document: of the output it shows, or its one recipe. */
export const shownPicture = ({ recipe, branches }: { recipe: Recipe; branches?: Branches | undefined }): AnyRecipe =>
  branches?.merges ? pictureOf(branches, shownOutput(branches)) : recipe

/** The branches that share a picture with one, through any merges. */
function together({ merges = [] }: Branches, branches: Branches, id: number): Set<number> {
  const group = new Set([id])
  const trees = merges.map((merge) => leavesOf(branches, merge.id))
  for (let size = 0; size < group.size; ) {
    size = group.size
    for (const leaves of trees) {
      if (leaves.some((leaf) => group.has(leaf))) for (const leaf of leaves) group.add(leaf)
    }
  }
  return group
}

function lasting(recipe: Recipe, seconds: number): Recipe {
  const effects = recipe.motion?.effects ?? []
  return parseRecipe({ ...recipe, motion: { seconds, effects } })
}

/** With one loop length for all that are merged: that of the branch `from`. */
export function inStep(branches: Branches, from: number): Branches {
  if (!branches.merges) return branches
  const seconds = secondsIn(branches.list.find((branch) => branch.id === from)!.recipe)
  const group = together(branches, branches, from)
  if (branches.list.every((branch) => !group.has(branch.id) || secondsIn(branch.recipe) === seconds)) return branches
  return {
    ...branches,
    list: branches.list.map((branch) =>
      group.has(branch.id) && secondsIn(branch.recipe) !== seconds ? { ...branch, recipe: lasting(branch.recipe, seconds) } : branch,
    ),
  }
}

/** Why a node cannot go into an input of a merge, or nothing where it can. */
export function refusedInput(branches: Branches, merge: number, slot: 0 | 1, from: number): string | undefined {
  if (treeOf(branches, from).includes(merge)) return 'A merge cannot take in its own picture.'
  if (mergeById(branches, merge)!.inputs[1 - slot] === from) return 'The two inputs of a merge must differ.'
}

/** Why two nodes cannot be merged, or nothing where they can. */
export function refusedMerge(branches: Branches, first: number, second: number): string | undefined {
  if (first === second) return 'The two inputs of a merge must differ.'
  if ((branches.merges?.length ?? 0) >= maxMerges) return `A photo takes ${maxMerges} merges at most.`
}

/** With a merge of two nodes, shown. As they were where it is refused. */
export function merged(branches: Branches, first: number, second: number): Branches {
  if (refusedMerge(branches, first, second)) return branches
  const id = Math.max(...nodeIds(branches)) + 1
  const merge: Merge = { id, inputs: [first, second], blend: 'normal', opacity: 1, post: [], seed: 1 }
  const next = inStep({ ...branches, merges: [...(branches.merges ?? []), merge], output: id }, leavesOf(branches, first)[0]!)
  return leavesOf(next, id).includes(next.selected) ? next : { ...next, selected: leavesOf(next, id)[0]! }
}

const replaced = (branches: Branches, id: number, change: (merge: Merge) => Merge): Branches => ({
  ...branches,
  merges: branches.merges!.map((merge) => (merge.id === id ? change(merge) : merge)),
})

export function rewired(branches: Branches, merge: number, slot: 0 | 1, from: number): Branches {
  if (mergeById(branches, merge)!.inputs[slot] === from || refusedInput(branches, merge, slot, from)) return branches
  const next = replaced(branches, merge, (each) => ({ ...each, inputs: each.inputs.with(slot, from) as [number, number] }))
  return inStep(next, leavesOf(next, mergeById(next, merge)!.inputs[0])[0]!)
}

export const swapped = (branches: Branches, id: number): Branches =>
  replaced(branches, id, (merge) => ({ ...merge, inputs: [merge.inputs[1], merge.inputs[0]] }))

export interface MergeChange {
  blend?: Blend
  opacity?: number
  /** `null` takes the mask away. */
  mask?: MergeMask | null
}

export const setMerge = (branches: Branches, id: number, { mask, ...change }: MergeChange): Branches =>
  replaced(branches, id, (merge) => {
    const next = { ...merge, ...change }
    if (mask === null) delete next.mask
    else if (mask) next.mask = mask
    return next
  })

/** The settings of a merge's effects as a recipe would hold them. */
export const effectRecipe = (branches: Branches, merge: Merge): Recipe => ({
  ...branches.list.find((branch) => branch.id === leavesOf(branches, merge.id)[0])!.recipe,
  post: [...merge.post],
})

/** Switches an effect of a merge off so that it can come back, on as it was or as made, or takes it away. */
export function mergeEffect(branches: Branches, id: number, effect: string, to: 'off' | 'on' | 'gone'): Branches {
  const merge = mergeById(branches, id)!
  const off = merge.bypassed ?? []
  const on = merge.post.find((step) => step.id === effect)
  const back = off.find((step) => step.id === effect)
  if (to === 'off' ? !on : to === 'on' ? on : !on && !back) return branches
  const kept = off.filter((step) => step.id !== effect)
  const without = merge.post.filter((step) => step.id !== effect)
  const added = () => back ?? parseRecipe({ ...effectRecipe(branches, merge), post: [{ id: effect }] }).post[0]!
  const post = to === 'on' ? ordered([...without, added()]) : without
  const bypassed: PostStep[] = to === 'off' ? [...kept, on!] : kept
  return replaced(branches, id, ({ bypassed: _, ...each }) => ({ ...each, post, ...(bypassed.length && { bypassed }) }))
}

/** A change to the settings of one effect of a merge. */
export const changedStep = (branches: Branches, id: number, step: PostStep): Branches =>
  replaced(branches, id, (merge) => ({ ...merge, post: merge.post.map((each) => (each.id === step.id ? step : each)) }))

/** The branches and merges of a merged picture, numbered in the order of its nodes. */
export function branchesFrom(picture: MergedRecipe, sources: (recipe: Recipe) => Branches['list'][number]['source']): Branches {
  const looks = picture.nodes.filter((node) => node.type === 'look')
  const merges = picture.nodes.filter((node) => node.type === 'merge')
  const numbers = new Map([...looks, ...merges].map((node, i) => [node.id, i + 1]))
  const list = looks.map((node, i) => {
    const { id: _, type: __, motion, ...fields } = node
    const recipe = parseRecipe({
      ...fields,
      version: 1,
      adjust: picture.adjust,
      faceDetail: picture.faceDetail,
      motion: { seconds: secondsIn(picture), effects: motion?.effects ?? [] },
    })
    return { id: i + 1, recipe, source: sources(recipe) }
  })
  const made: Branches = {
    list,
    selected: 1,
    merges: merges.map(({ id, type: _, inputs, ...merge }) => ({
      ...merge,
      id: numbers.get(id)!,
      inputs: [numbers.get(inputs[0])!, numbers.get(inputs[1])!],
    })),
  }
  const last = numbers.get(picture.nodes.at(-1)!.id)!
  return { ...made, output: last, selected: leavesOf(made, last)[0]! }
}
