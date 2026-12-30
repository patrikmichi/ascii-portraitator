import { TypeIcon } from 'lucide-react'
import { DropdownMenuItem, DropdownMenuSeparator, DropdownMenuSub, DropdownMenuSubTrigger, DropdownMenuContent } from '@/components/ui/dropdown-menu'
import { registry } from '../../effects'
import { maxMerges } from '../../engine'
import { needsMask } from '../catalog'
import { styleChoices } from '../inspector/styleChoices'
import { branchName, mostBranches, type Branches } from './branches'
import { mergeById, mergeName, merged, nodeIds, refusedMerge } from './merges'
import { useBranch, useLiveFlow } from './context'
import { offers } from './graph'

/** Every style under its group, each a menu item. */
export function StyleItems({ onChoose }: { onChoose(style: string): void }) {
  return styleChoices.map((group) => (
    <DropdownMenuSub key={group.label}>
      <DropdownMenuSubTrigger>{group.label}</DropdownMenuSubTrigger>
      <DropdownMenuContent side="right">
        {group.items.map(({ value, label }) => (
          <DropdownMenuItem key={value} onClick={() => onChoose(value)}>
            {label}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenuSub>
  ))
}

/** The effects a branch can still take. `after` is the node they are asked for at. */
export function EffectItems({ branch, after }: { branch: number; after?: string | undefined }) {
  const { flow, recipe } = useBranch(branch, useLiveFlow())
  const free = offers(recipe).effects.filter((id) => flow.cutout.has || !needsMask(id))
  return registry.post
    .filter(({ id }) => free.includes(id))
    .map(({ id, label }) => (
      <DropdownMenuItem key={id} onClick={() => flow.addEffect(branch, id, after)}>
        {label}
      </DropdownMenuItem>
    ))
}

export function Submenu({ label, disabled, children }: { label: string; disabled?: boolean; children: React.ReactNode }) {
  return (
    <DropdownMenuSub disabled={disabled ?? false}>
      <DropdownMenuSubTrigger>{label}</DropdownMenuSubTrigger>
      <DropdownMenuContent side="right">{children}</DropdownMenuContent>
    </DropdownMenuSub>
  )
}

const mergeLabel = ({ list, selected, merges = [] }: Branches): string => {
  if (merges.length >= maxMerges) return 'Merge (four at most)'
  return `Merge ${branchName(list.findIndex(({ id }) => id === selected)).toLowerCase()} with`
}

/** What Add node offers: another branch, or more for the selected one. */
export function AddItems() {
  const flow = useLiveFlow()
  const { list, selected } = flow.branches
  const { recipe } = useBranch(selected, flow)
  const offer = offers(recipe)
  const name = branchName(list.findIndex(({ id }) => id === selected)).toLowerCase()
  const full = list.length >= mostBranches
  const merges = flow.branches.merges?.length ?? 0
  return (
    <>
      <Submenu label={full ? 'New branch (four at most)' : 'New branch'} disabled={full}>
        <StyleItems onChoose={flow.addBranch} />
      </Submenu>
      <DropdownMenuSeparator />
      <Submenu label={`Effect in ${name}`} disabled={!offer.effects.length}>
        <EffectItems branch={selected} />
      </Submenu>
      <Submenu label={`Style layer in ${name}`} disabled={!offer.style}>
        <StyleItems onChoose={(style) => flow.addLayer(selected, style)} />
      </Submenu>
      <DropdownMenuItem disabled={!offer.text} onClick={() => flow.addText(selected)}>
        <TypeIcon />
        Text in {name}
      </DropdownMenuItem>
      <DropdownMenuSeparator />
      <Submenu label={mergeLabel(flow.branches)} disabled={nodeIds(flow.branches).length < 2 || merges >= maxMerges}>
        <MergeWithItems from={selected} />
      </Submenu>
    </>
  )
}


/** What a branch or a merge is called where one is chosen. */
export function nodeLabel({ list, merges = [] }: Branches, id: number): string {
  const branch = list.findIndex((each) => each.id === id)
  return branch >= 0 ? branchName(branch) : mergeName(merges.findIndex((merge) => merge.id === id))
}

/** Merges a finished picture with another, which goes on top of it. */
export function MergeWithItems({ from }: { from: number }) {
  const flow = useLiveFlow()
  return nodeIds(flow.branches)
    .filter((id) => id !== from)
    .map((id) => (
      <DropdownMenuItem key={id} disabled={refusedMerge(flow.branches, from, id) !== undefined} onClick={() => flow.merge((now) => merged(now, from, id))}>
        {nodeLabel(flow.branches, id)}
      </DropdownMenuItem>
    ))
}

/** The effects a merge can still take. */
export function MergeEffectItems({ merge }: { merge: number }) {
  const flow = useLiveFlow()
  const has = new Set(mergeById(flow.branches, merge)!.post.map(({ id }) => id))
  return registry.post
    .filter(({ id }) => !has.has(id) && (flow.cutout.has || !needsMask(id)))
    .map(({ id, label }) => (
      <DropdownMenuItem key={id} onClick={() => flow.addMergeEffect(merge, id)}>
        {label}
      </DropdownMenuItem>
    ))
}
