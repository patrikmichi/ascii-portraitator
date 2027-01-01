import type { ReactNode } from 'react'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { Field } from './Field'
import { SearchSelect } from './SearchSelect'

interface Option {
  value: string
  label: string
  /** Shown before the label. */
  icon?: ReactNode
  /** Offered but not open to choice. */
  disabled?: boolean
}

interface Props {
  /** Always a list to choose from, however few the options are. */
  list?: boolean
  label: string
  value: string
  initial?: string | undefined
  options: readonly Option[]
  disabled?: boolean | undefined
  onChange(value: string): void
}

/** Options that fit side by side are shown so, others in a list, with a search when it is long. */
export function SelectSetting({ label, value, initial, options, disabled, list, onChange }: Props) {
  // The parts are equally wide, so the longest name decides; its padding is as wide as three characters.
  const longest = Math.max(...options.map((option) => option.label.length))
  const segmented = !list && options.length <= 4 && options.length * (longest + 3) <= 38
  const chosen = options.find((option) => option.value === value)
  const onReset = initial === undefined || value === initial ? undefined : () => onChange(initial)

  if (segmented) {
    return (
      <Field label={label} disabled={disabled} onReset={onReset}>
        {(ids) => (
          <ToggleGroup
            aria-labelledby={ids.label}
            spacing={0}
            className="mt-1 w-full rounded-lg bg-muted p-0.5"
            disabled={disabled}
            value={[value]}
            // Pressing the pressed option again keeps it.
            onValueChange={(next) => next[0] && onChange(next[0] as string)}
          >
            {options.map((option) => (
              <ToggleGroupItem
                key={option.value}
                value={option.value}
                disabled={option.disabled ?? false}
                className="h-7 flex-1 rounded-md! text-xs text-muted-foreground aria-pressed:bg-background aria-pressed:text-foreground pointer-coarse:h-11"
              >
                {option.label}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        )}
      </Field>
    )
  }
  return (
    <Field
      label={label}
      disabled={disabled}
      onReset={onReset}
      value={
        options.length > 11 ? (
          <SearchSelect label={label} value={value} groups={[{ label: '', items: options }]} disabled={disabled} className="max-w-40 text-xs" onChange={onChange} />
        ) : (
        <Select value={value} disabled={disabled} onValueChange={(next) => next !== null && onChange(next)}>
          <SelectTrigger aria-label={label} size="sm" className="max-w-40 text-xs pointer-coarse:h-11!">
            <SelectValue>
              {() => (
                <>
                  {chosen?.icon}
                  {chosen?.label ?? 'Custom'}
                </>
              )}
            </SelectValue>
          </SelectTrigger>
          <SelectContent alignItemWithTrigger={false} align="end" className="w-auto">
            {options.map((option) => (
              <SelectItem key={option.value} value={option.value} disabled={option.disabled ?? false}>
                {option.icon}
                {option.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        )
      }
    />
  )
}
