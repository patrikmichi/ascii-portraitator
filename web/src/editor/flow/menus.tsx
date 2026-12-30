import { TypeIcon } from 'lucide-react'
import { DropdownMenuItem, DropdownMenuSeparator, DropdownMenuSub, DropdownMenuSubTrigger, DropdownMenuContent } from '@/components/ui/dropdown-menu'
import { registry } from '../../effects'
import { needsMask } from '../catalog'
import { styleChoices } from '../inspector/styleChoices'
import { branchName, mostBranches } from './branches'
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

/** What Add node offers: another branch, or more for the selected one. */
export function AddItems() {
  const flow = useLiveFlow()
  const { list, selected } = flow.branches
  const { recipe } = useBranch(selected, flow)
  const offer = offers(recipe)
  const name = branchName(list.findIndex(({ id }) => id === selected)).toLowerCase()
  const full = list.length >= mostBranches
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
    </>
  )
}

