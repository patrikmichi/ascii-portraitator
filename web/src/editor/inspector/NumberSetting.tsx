import { useState } from 'react'
import { Input } from '@/components/ui/input'
import { Slider } from '@/components/ui/slider'
import { formatNumber } from '../catalog'
import { Field } from './Field'
import { neutralOf, unitOf, type Unit } from './units'
import { useDragged } from './useDragged'

interface Props {
  label: string
  value: number
  initial: number
  min: number
  max: number
  step: number
  integer?: boolean | undefined
  /** The setting's id, from which its unit is read. */
  id?: string | undefined
  /** The unit where the id and the range do not tell it. */
  unit?: Unit | undefined
  /** What the largest value is called, shown in place of its number. */
  maxText?: string | undefined
  disabled?: boolean | undefined
  onChange(value: number, transient?: boolean): void
  onCommit(): void
}

/** A slider with a typed value. A slider drag is one change. */
export function NumberSetting(props: Props) {
  const { label, value, initial, min, max, step, integer, maxText, disabled, onChange, onCommit } = props
  const [draft, setDraft] = useState<string>()
  const [error, setError] = useState<string>()
  const dragged = useDragged(value, (next: number) => onChange(next, true), onCommit)

  // The typed value and the messages are in the unit shown; the slider keeps the setting's own.
  const { suffix, scale } = props.unit ?? unitOf({ id: props.id ?? '', min, max, integer })
  const read = (own: number) => formatNumber(own * scale, step * scale)
  const named = dragged.value === max ? maxText : undefined
  const shown = draft ?? named ?? read(dragged.value)

  const discard = () => {
    setDraft(undefined)
    setError(undefined)
  }
  const enter = () => {
    if (draft === undefined) return
    const entered = Number(draft.trim().replace(',', '.'))
    const typed = entered / scale
    if (!draft.trim() || !(typed >= min && typed <= max) || (integer && !Number.isInteger(typed))) {
      setError(`Enter a ${integer ? 'whole number' : 'number'} from ${read(min)} to ${read(max)}.`)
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
        <span className="flex items-center font-mono text-xs tabular-nums">
          <Input
            type="text"
            inputMode="decimal"
            aria-label={`${label} value`}
            aria-invalid={error !== undefined}
            className="box-content h-6 rounded-sm border-transparent bg-transparent px-1 py-0 text-right font-mono text-xs hover:border-input focus-visible:border-input aria-invalid:border-destructive md:text-xs dark:bg-transparent pointer-coarse:h-9"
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
          {suffix && !(named && draft === undefined) && <span className="text-muted-foreground">{suffix}</span>}
        </span>
      }
    >
      <Slider
        label={label}
        neutral={neutralOf(props.id ?? '')}
        valueText={named}
        min={min}
        max={max}
        step={step}
        largeStep={step * 10}
        disabled={disabled}
        value={dragged.value}
        onValueChange={(next) => {
          discard()
          dragged.change(next as number)
        }}
        onValueCommitted={dragged.commit}
      />
    </Field>
  )
}
