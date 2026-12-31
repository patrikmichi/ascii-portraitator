/** Branches as the projects and kept work of before hold them. */
import type { Branches, SavedBranches } from '../../../src/editor/flow/branches'
import { nodeIds, shownOutput } from '../../../src/editor/flow/merges'

export function savedBranches(branches: Branches): SavedBranches {
  const { list, selected, merges } = branches
  const places = new Map(nodeIds(branches).map((id, i) => [id, i + 1]))
  return {
    branches: list.map(({ recipe }) => recipe),
    selected: list.findIndex(({ id }) => id === selected),
    ...(list.some(({ bypassed }) => bypassed) && { bypassed: list.map(({ bypassed }) => bypassed ?? []) }),
    ...(merges && {
      merges: merges.map(({ id: _, inputs, ...merge }) => ({ ...merge, inputs: [places.get(inputs[0])!, places.get(inputs[1])!] as const })),
      output: places.get(shownOutput(branches))!,
    }),
  }
}
