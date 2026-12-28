import { Switch } from '@/components/ui/switch'
import { Field } from './Field'

interface Props {
  label: string
  checked: boolean
  initial?: boolean | undefined
  disabled?: boolean | undefined
  onChange(checked: boolean): void
}

export function SwitchSetting({ label, checked, initial, disabled, onChange }: Props) {
  return (
    <Field
      label={label}
      disabled={disabled}
      onReset={initial === undefined || checked === initial ? undefined : () => onChange(initial)}
      value={<Switch aria-label={label} checked={checked} disabled={disabled} onCheckedChange={onChange} />}
    />
  )
}
