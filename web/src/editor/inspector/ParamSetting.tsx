import { useRef } from 'react'
import { Input } from '@/components/ui/input'
import type { Param, ParamValue } from '../../engine'
import { stepOf } from '../catalog'
import { ColorSetting } from './ColorSetting'
import { Field } from './Field'
import { NumberSetting } from './NumberSetting'
import { SelectSetting } from './SelectSetting'
import { SwitchSetting } from './SwitchSetting'

interface Props {
  param: Param
  value: ParamValue
  disabled?: boolean | undefined
  error?: string | undefined
  onChange(value: ParamValue, transient?: boolean): void
  onCommit(): void
}

/** Text typed in one go is one change. */
function TextSetting({ param, value, disabled, error, onChange, onCommit }: Props & { param: { maxLength: number } }) {
  const focused = useRef(false)
  return (
    <Field
      label={param.label}
      disabled={disabled}
      error={error}
      onReset={value === param.default ? undefined : () => onChange(param.default)}
    >
      {(ids) => (
        <Input
          aria-labelledby={ids.label}
          aria-describedby={ids.error}
          aria-invalid={error !== undefined}
          maxLength={param.maxLength}
          spellCheck={false}
          disabled={disabled}
          value={value as string}
          onChange={(event) => onChange(event.target.value, focused.current)}
          onFocus={() => (focused.current = true)}
          onBlur={() => {
            focused.current = false
            onCommit()
          }}
          onKeyDown={(event) => event.key === 'Enter' && onCommit()}
        />
      )}
    </Field>
  )
}

/** The control of one setting of an effect, chosen by the schema's type. */
export function ParamSetting(props: Props) {
  const { param, value, disabled, onChange, onCommit } = props
  const common = { label: param.label, disabled, onCommit }
  switch (param.type) {
    case 'number':
      return (
        <NumberSetting
          {...common}
          id={param.id}
          value={value as number}
          initial={param.default}
          min={param.min}
          max={param.max}
          step={stepOf(param)}
          integer={param.integer}
          onChange={onChange}
        />
      )
    case 'choice':
      return <SelectSetting {...common} value={value as string} initial={param.default} options={param.options} onChange={onChange} />
    case 'boolean':
      return <SwitchSetting {...common} checked={value as boolean} initial={param.default} onChange={onChange} />
    case 'color':
      return <ColorSetting {...common} value={value as string} initial={param.default} onChange={onChange} />
    case 'text':
      return <TextSetting {...props} param={param} />
  }
}
