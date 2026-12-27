import { useState } from 'react'
import { Input } from '@/components/ui/input'
import { Slider } from '@/components/ui/slider'
import { formatNumber } from '../catalog'
import { Field } from './Field'

interface Props {
  label: string
  value: number
  initial: number
  min: number
  max: number
  step: number
  integer?: boolean | undefined
  disabled?: boolean | undefined
  onChange(value: number, transient?: boolean): void
  onCommit(): void
}

/** A slider with a typed value. A slider drag is one change. */
export function NumberSetting(props: Props) {
  const { label, value, initial, min, max, step, integer, disabled, onChange, onCommit } = props
  const [draft, setDraft] = useState<string>()
  const [error, setError] = useState<string>()

  const shown = draft ?? formatNumber(value, step)

  const discard = () => {
    setDraft(undefined)
    setError(undefined)
  }
  const enter = () => {
    if (draft === undefined) return
    const typed = Number(draft.trim().replace(',', '.'))
    if (!draft.trim() || !(typed >= min && typed <= max) || (integer && !Number.isInteger(typed))) {
      setError(`Enter a ${integer ? 'whole number' : 'number'} from ${min} to ${max}.`)
      return
    }
    discard()
    if (typed !== value) onChange(typed)
  }

  return (
    <Field
      label={label}
      disabled={disabled}
      error={error}
      onReset={
        value === initial
          ? undefined
          : () => {
              discard()
              onChange(initial)
            }
      }
      value={
        <Input
          type="text"
          inputMode="decimal"
          aria-label={`${label} value`}
          aria-invalid={error !== undefined}
          className="-mr-1.5 box-content h-7 px-1.5 py-0 text-right tabular-nums not-aria-invalid:pointer-fine:not-hover:not-focus:border-transparent pointer-fine:not-hover:not-focus:bg-transparent pointer-coarse:mr-0 pointer-coarse:h-9"
          style={{ width: `${Math.max(shown.length, 2)}ch` }}
          disabled={disabled}
          value={shown}
          onChange={(event) => setDraft(event.target.value)}
          onBlur={enter}
          onKeyDown={(event) => {
            if (event.key === 'Enter') enter()
            if (event.key === 'Escape') discard()
          }}
        />
      }
    >
      <Slider
        label={label}
        min={min}
        max={max}
        step={step}
        largeStep={step * 10}
        disabled={disabled}
        value={value}
        onValueChange={(next) => {
          discard()
          onChange(next as number, true)
        }}
        onValueCommitted={onCommit}
      />
    </Field>
  )
}
