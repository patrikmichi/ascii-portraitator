import type { ReactNode } from 'react'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { Field } from './Field'

interface Option {
  value: string
  label: string
  /** Shown before the label. */
  icon?: ReactNode
}

interface Props {
  label: string
  value: string
  initial?: string | undefined
  options: readonly Option[]
  disabled?: boolean | undefined
  onChange(value: string): void
}

/** Four or fewer short options are shown side by side, others in a list. */
export function SelectSetting({ label, value, initial, options, disabled, onChange }: Props) {
  const segmented = options.length <= 4 && options.reduce((sum, option) => sum + option.label.length, 0) <= 26
  const chosen = options.find((option) => option.value === value)
  return (
    <Field
      label={label}
      disabled={disabled}
      onReset={initial === undefined || value === initial ? undefined : () => onChange(initial)}
    >
      {(ids) =>
        segmented ? (
          <ToggleGroup
            aria-labelledby={ids.label}
            spacing={0}
            className="w-full rounded-lg border border-input p-px"
            disabled={disabled}
            value={[value]}
            // Pressing the pressed option again keeps it.
            onValueChange={(next) => next[0] && onChange(next[0] as string)}
          >
            {options.map((option) => (
              <ToggleGroupItem key={option.value} value={option.value} className="flex-1 rounded-md! text-muted-foreground">
                {option.label}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        ) : (
          <Select value={value} disabled={disabled} onValueChange={(next) => next !== null && onChange(next)}>
            <SelectTrigger aria-labelledby={ids.label} className="w-full">
              <SelectValue>
                {() => (
                  <>
                    {chosen?.icon}
                    {chosen?.label ?? 'Custom'}
                  </>
                )}
              </SelectValue>
            </SelectTrigger>
            <SelectContent alignItemWithTrigger={false}>
              {options.map((option) => (
                <SelectItem key={option.value} value={option.value}>
                  {option.icon}
                  {option.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )
      }
    </Field>
  )
}
