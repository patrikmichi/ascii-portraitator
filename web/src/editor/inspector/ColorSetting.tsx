import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { normalizeColor } from '../../engine'
import { Field } from './Field'

interface Props {
  label: string
  value: string
  initial?: string | undefined
  disabled?: boolean | undefined
  onChange(value: string, transient?: boolean): void
  onCommit(): void
}

export function ColorSetting({ label, value, initial, disabled, onChange, onCommit }: Props) {
  const [draft, setDraft] = useState<string>()
  const [error, setError] = useState<string>()
  const [picker, setPicker] = useState<HTMLInputElement | null>(null)

  // React's `onChange` follows the picker while it moves; the browser's own `change` ends the move.
  useEffect(() => {
    picker?.addEventListener('change', onCommit)
    return () => picker?.removeEventListener('change', onCommit)
  }, [picker, onCommit])

  const discard = () => {
    setDraft(undefined)
    setError(undefined)
  }
  const enter = () => {
    if (draft === undefined) return
    const color = normalizeColor(draft)
    if (!color) return setError('Enter a color such as #2C0842')
    discard()
    if (color !== value) onChange(color)
  }

  return (
    <Field
      label={label}
      disabled={disabled}
      onReset={initial === undefined || value === initial ? undefined : () => onChange(initial)}
      value={
      <Popover
        onOpenChange={(open) => {
          if (open) return
          discard()
          onCommit()
        }}
      >
        <PopoverTrigger
          disabled={disabled}
          render={
            <Button variant="ghost" className="h-8 bg-muted px-2 font-mono text-xs font-normal text-foreground pointer-coarse:h-11" aria-label={`${label}: ${value}`} />
          }
        >
          <span aria-hidden="true" className="size-4 shrink-0 rounded-sm border" style={{ background: value }} />
          <span className="tabular-nums">{value}</span>
        </PopoverTrigger>
        <PopoverContent align="end" className="w-56 p-3" aria-label={label}>
          <input
            ref={setPicker}
            type="color"
            aria-label={`${label} picker`}
            className="h-24 w-full cursor-pointer rounded-md border bg-transparent p-1"
            value={value.toLowerCase()}
            onChange={(event) => onChange(event.target.value.toUpperCase(), true)}
          />
          <Input
            aria-label={`${label} hex value`}
            aria-invalid={error !== undefined}
            spellCheck={false}
            value={draft ?? value}
            onChange={(event) => setDraft(event.target.value)}
            onBlur={enter}
            onKeyDown={(event) => event.key === 'Enter' && enter()}
          />
          {error && (
            <p role="alert" className="text-xs text-destructive">
              {error}
            </p>
          )}
        </PopoverContent>
      </Popover>
      }
    />
  )
}
