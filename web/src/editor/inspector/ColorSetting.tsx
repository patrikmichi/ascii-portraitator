import { createContext, useContext, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { loadRecent, storeRecent } from '../presets'
import { withRecent } from './color'
import { ColorPicker } from './ColorPicker'
import { Field } from './Field'
import { useDragged } from './useDragged'

/** The colors of the look in use, which every picker offers. */
export const LookColors = createContext<readonly string[]>([])

interface Props {
  label: string
  value: string
  initial?: string | undefined
  disabled?: boolean | undefined
  onChange(value: string, transient?: boolean): void
  onCommit(): void
}

export function ColorSetting({ label, value, initial, disabled, onChange, onCommit }: Props) {
  const look = useContext(LookColors)
  const row = useRef<HTMLDivElement>(null)
  const opened = useRef(value)
  const [recent, setRecent] = useState<string[]>([])
  const dragged = useDragged(value, (next: string) => onChange(next, true), onCommit)

  return (
    <Field
      ref={row}
      label={label}
      disabled={disabled}
      onReset={initial === undefined || value === initial ? undefined : () => onChange(initial)}
      value={
        <Popover
          onOpenChange={(open) => {
            if (open) {
              opened.current = value
              return setRecent(loadRecent())
            }
            dragged.commit()
            if (dragged.value !== opened.current) storeRecent(withRecent(loadRecent(), dragged.value))
          }}
        >
          <PopoverTrigger
            disabled={disabled}
            render={
              <Button variant="ghost" className="h-8 gap-2 bg-muted pr-2.5 pl-1.5 font-mono text-xs font-normal text-foreground pointer-coarse:h-11" aria-label={`${label}: ${dragged.value}`} />
            }
          >
            <span aria-hidden="true" className="size-5 shrink-0 rounded-full border border-foreground/20" style={{ background: dragged.value }} />
            <span className="tabular-nums">{dragged.value}</span>
          </PopoverTrigger>
          {/* Beside the whole row, so that neither the name nor the value is covered. */}
          <PopoverContent anchor={row} side="left" align="center" sideOffset={12} collisionPadding={8} className="max-h-(--available-height) w-60 overflow-y-auto p-3" aria-label={label}>
            <ColorPicker
              label={label}
              value={dragged.value}
              look={look}
              recent={recent}
              onChange={(next, transient) => (transient ? dragged.change(next) : onChange(next))}
              onCommit={dragged.commit}
            />
          </PopoverContent>
        </Popover>
      }
    />
  )
}
