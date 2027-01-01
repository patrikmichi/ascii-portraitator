/** Made-up work of before, opened and saved again: every output draws what the branches drew. */
import { expect, test } from 'vitest'
import { parseRecipe } from '../../../src/effects'
import type { Recipe } from '../../../src/engine'
import { pictureOfDoc } from '../../../src/editor/document/picture'
import { viewOf } from '../../../src/editor/document/state'
import { added, single, type Branches } from '../../../src/editor/flow/branches'
import { inStep, merged, mergeEffect, rewired, outputs, pictureOf, refusedMerge, setMerge, showOutput, leavesOf } from '../../../src/editor/flow/merges'
import { reduce, start, type Doc } from '../../../src/editor/history'
import { readKept, settingsEntry } from '../../../src/editor/keep/record'
import { readProject, writeProject } from '../../../src/editor/project/file'
import { savedBranches } from '../flow/saved'

const source = { kind: 'look' as const, id: 'classic' }
const image = { width: 2, height: 2, data: new Uint8ClampedArray(16).fill(255) }

function made(seed: number): Branches {
  let state = seed
  const below = (n: number) => ((state = (state * 48271) % 2147483647), state % n)
  const pick = <T,>(of: readonly T[]) => of[below(of.length)]!
  const some = <T,>(of: readonly T[]) => of.filter(() => below(3) === 0)
  const effects = () => some([{ id: 'grain' }, { id: 'vignette' }, { id: 'bloom' }, { id: 'crt', params: { rate: 1 } }])
  const recipe = (): Recipe => {
    const seconds = pick([3, 3, 1, 5, 8])
    const motion = some([{ id: 'shimmer' }])
    return parseRecipe({
      version: 1,
      style: { id: pick(['ascii', 'halftone', 'dither', 'mosaic']) },
      post: effects(),
      ...((seconds !== 3 || motion.length > 0) && { motion: { seconds, effects: motion } }),
      ...(below(3) === 0 && { texts: [{ content: 'IN', into: true }, { content: 'ON' }].slice(below(2)) }),
      ...(below(4) === 0 && { layers: [{ style: { id: pick(['braille', 'halftone']) } }] }),
    })
  }
  const content = () => ({ recipe: recipe(), source, ...(below(4) === 0 && { bypassed: parseRecipe({ version: 1, style: { id: 'ascii' }, post: [{ id: 'wave' }] }).post }) })
  let branches = single(content())
  for (let i = below(4); i > 0; i--) branches = added(branches, content())
  for (let i = below(4); i > 0; i--) {
    const tops = outputs(branches)
    const [first, second] = [pick([...tops, ...branches.list.map(({ id }) => id)]), pick(tops)]
    if (first === second || refusedMerge(branches, first, second)) continue
    branches = merged(branches, first, second)
    const id = branches.merges!.at(-1)!.id
    branches = setMerge(branches, id, {
      blend: pick(['normal', 'screen', 'multiply']),
      opacity: pick([1, 0.5]),
      ...(below(3) === 0 && { mask: { source: pick(['light', 'dark', 'person', 'background']), softness: 0.2, invert: below(2) === 0 } as never }),
    })
    if (below(3) === 0) branches = mergeEffect(branches, id, pick(['grain', 'vignette']), 'on')
    if (below(4) === 0) branches = mergeEffect(mergeEffect(branches, id, 'bloom', 'on'), id, 'bloom', 'off')
    branches = inStep(branches, leavesOf(branches, id)[0]!)
    // An earlier merge may come to take one listed after it.
    if (below(2) === 0) branches = rewired(branches, pick(branches.merges!).id, pick([0, 1] as const), pick(branches.merges!).id)
  }
  return branches
}

/** The picture of every branch, or of every output where there are merges. */
function drawn(doc: Doc, branches: Branches) {
  const tops = branches.merges ? outputs(branches) : branches.list.map(({ id }) => id)
  return tops.map((id) => {
    const action = branches.merges ? { type: 'output' as const, id } : { type: 'select' as const, id }
    return JSON.parse(JSON.stringify(pictureOfDoc(reduce(start(doc), action).present)))
  })
}

function read(settings: unknown): Doc {
  const read = readKept({ photo: { id: 'p', name: 'me.png', blob: new Blob() }, settings, mask: undefined, picture: undefined })
  if (read.kind !== 'work') throw new Error(read.kind)
  return read.work.doc
}

test('made-up branches draw the same after opening, saving, and as a project', { timeout: 20_000 }, async () => {
  for (let seed = 1; seed <= 300; seed++) {
    const branches = made(seed)
    const tops = branches.merges ? outputs(branches) : branches.list.map(({ id }) => id)
    const shown = branches.merges ? showOutput(branches, tops[0]!) : branches
    const old = tops.map((id) => JSON.parse(JSON.stringify(pictureOf(shown, id))))
    const { merges, ...saved } = savedBranches(shown)
    const opened = read({
      version: merges ? 2 : 1,
      photo: 'p',
      cutout: false,
      picture: false,
      ...saved,
      ...(merges && { merges }),
      sources: shown.list.map(() => source),
      strengths: shown.list.map(() => null),
      positions: {},
    })
    const same = viewOf(opened)?.branches
    expect(same, `seed ${seed} is one Studio says`).toBeDefined()
    expect(drawn(opened, same!), `seed ${seed} opened`).toEqual(old)
    const kept = read(JSON.parse(JSON.stringify(settingsEntry({ doc: opened, cutout: false }, 'p'))))
    expect(drawn(kept, same!), `seed ${seed} kept`).toEqual(old)
    const file = await writeProject(image, { name: 'me.png', mask: undefined, cutout: false, frame: undefined, recipe: kept.recipe, canvas: kept.canvas, marks: kept.marks })
    const project = await readProject(file, async () => image)
    if (project.canvas) expect(project.canvas.graph, `seed ${seed} project`).toEqual(kept.canvas!.graph)
  }
})
