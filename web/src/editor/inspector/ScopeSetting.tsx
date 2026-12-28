import type { Scope } from '../../engine'
import { SelectSetting } from './SelectSetting'

const scopes = [
  { value: 'all', label: 'All' },
  { value: 'subject', label: 'Subject' },
  { value: 'background', label: 'Background' },
]

/** Which part of the picture an effect changes. */
export function ScopeSetting({ effect, value, disabled, onChange }: { effect: string; value: Scope; disabled: boolean; onChange(scope: Scope): void }) {
  return (
    <SelectSetting
      label={`Apply ${effect.toLowerCase()} to`}
      value={value}
      options={scopes}
      disabled={disabled}
      onChange={(scope) => onChange(scope as Scope)}
    />
  )
}
