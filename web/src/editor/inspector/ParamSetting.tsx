import { memo, useRef } from 'react'
import { Input } from '@/components/ui/input'
import type { Param, ParamValue, Place } from '../../engine'
import { stepOf } from '../catalog'
import { ColorSetting } from './ColorSetting'
import { CurveSetting } from './CurveSetting'
import { Field } from './Field'
import { NumberSetting } from './NumberSetting'
import { PointSetting } from './PointSetting'
import { SelectSetting } from './SelectSetting'
import { SwitchSetting } from './SwitchSetting'

interface Props {
  param: Param
  value: ParamValue
  /** The name of the effect the setting is of, where its control says it. */
  of?: string | undefined
  disabled?: boolean | undefined
  error?: string | undefined
  /** One handler for all rows, so that a change of one setting leaves the others be. */
  onChange(id: string, value: ParamValue, transient?: boolean): void
  onCommit(): void
}

/** Text typed in one go is one change. */
function TextSetting({ param, value, disabled, error, onChange, onCommit }: Props & { param: { maxLength: number } }) {
  const focused = useRef(false)
  const change = (next: string, transient?: boolean) => onChange(param.id, next, transient)
  return (
    <Field
      label={param.label}
      disabled={disabled}
      error={error}
      onReset={value === param.default ? undefined : () => change(param.default as string)}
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
          onChange={(event) => change(event.target.value, focused.current)}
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
export const ParamSetting = memo(function ParamSetting(props: Props) {
  const { param, value, disabled, onCommit } = props
  const onChange = (next: ParamValue, transient?: boolean) => props.onChange(param.id, next, transient)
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
          maxText={param.maxText}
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
    case 'point':
      return <PointSetting {...common} of={props.of} value={value as Place} initial={param.default} onChange={onChange} />
    case 'curve':
      return <CurveSetting params={[param]} values={{ [param.id]: value }} disabled={disabled ?? false} onChange={props.onChange} onCommit={onCommit} />
  }
})
