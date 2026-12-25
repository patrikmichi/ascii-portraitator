import { Button } from '@/components/ui/button'
import { Slider } from '@/components/ui/slider'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'

export interface Brush {
  erase: boolean
  /** Across, in pixels of the screen. */
  size: number
}

interface Props {
  brush: Brush
  onChange(brush: Brush): void
  onDone(): void
}

export function BrushBar({ brush, onChange, onDone }: Props) {
  return (
    <div role="group" aria-label="Refine edges" className="flex shrink-0 flex-wrap items-center justify-center gap-3 px-3 pt-3 short:pt-2">
      <ToggleGroup
        aria-label="Brush"
        spacing={0}
        className="rounded-lg border border-input p-px"
        value={[brush.erase ? 'erase' : 'restore']}
        onValueChange={(next) => next[0] && onChange({ ...brush, erase: next[0] === 'erase' })}
      >
        <ToggleGroupItem value="erase" className="rounded-md!">
          Erase
        </ToggleGroupItem>
        <ToggleGroupItem value="restore" className="rounded-md!">
          Restore
        </ToggleGroupItem>
      </ToggleGroup>
      <div className="flex w-40 items-center gap-2">
        <span aria-hidden="true" className="text-xs">
          Size
        </span>
        <Slider label="Brush size" min={6} max={160} value={brush.size} onValueChange={(size) => onChange({ ...brush, size: size as number })} />
      </div>
      <Button onClick={onDone}>Done</Button>
    </div>
  )
}
