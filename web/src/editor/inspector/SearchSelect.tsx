import {
  Combobox,
  ComboboxCollection,
  ComboboxContent,
  ComboboxGroup,
  ComboboxItem,
  ComboboxLabel,
  ComboboxTrigger,
} from '@/components/ui/combobox'
import type { ReactNode } from 'react'

export interface Choice {
  value: string
  label: string
  /** Shown before the label. */
  icon?: ReactNode
}

export interface ChoiceGroup {
  label: string
  items: readonly Choice[]
}

interface Props {
  label: string
  value: string
  groups: readonly ChoiceGroup[]
  disabled?: boolean | undefined
  className?: string
  onChange(value: string): void
}

/** A long list of choices, with a search over it. Unnamed groups have no heading. */
export function SearchSelect({ label, value, groups, disabled, className, onChange }: Props) {
  const chosen = groups.flatMap((group) => group.items).find((item) => item.value === value)
  return (
    <Combobox
      items={groups}
      value={chosen ?? null}
      disabled={disabled}
      onValueChange={(next: Choice | null) => next && onChange(next.value)}
    >
      <ComboboxTrigger aria-label={label} className={className}>
        {chosen?.label ?? 'Custom'}
      </ComboboxTrigger>
      <ComboboxContent search={`Search ${label.toLowerCase()}`} aria-label={label}>
        {((group: ChoiceGroup) => (
          <ComboboxGroup key={group.label} items={group.items}>
            {group.label && <ComboboxLabel>{group.label}</ComboboxLabel>}
            <ComboboxCollection>
              {(item: Choice) => (
                <ComboboxItem key={item.value} value={item}>
                  {item.icon}
                  {item.label}
                </ComboboxItem>
              )}
            </ComboboxCollection>
          </ComboboxGroup>
        )) as never}
      </ComboboxContent>
    </Combobox>
  )
}
