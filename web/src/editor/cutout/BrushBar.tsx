import { Button } from '@/components/ui/button'
import { Slider } from '@/components/ui/slider'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { ActionBar } from '../ActionBar'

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
    <ActionBar role="group" aria-label="Refine edges" className="gap-3 @max-xl:gap-2 @max-[23rem]:gap-1">
      <ToggleGroup
        aria-label="Brush"
        spacing={0}
        className="h-(--control) rounded-lg bg-muted p-0.5"
        value={[brush.erase ? 'erase' : 'restore']}
        onValueChange={(next) => next[0] && onChange({ ...brush, erase: next[0] === 'erase' })}
      >
        <ToggleGroupItem value="erase" className="h-full rounded-md! @max-[23rem]:px-1.5 text-muted-foreground aria-pressed:bg-background aria-pressed:text-foreground">
          Erase
        </ToggleGroupItem>
        <ToggleGroupItem value="restore" className="h-full rounded-md! @max-[23rem]:px-1.5 text-muted-foreground aria-pressed:bg-background aria-pressed:text-foreground">
          Restore
        </ToggleGroupItem>
      </ToggleGroup>
      <div className="flex w-40 min-w-16 shrink items-center gap-2 @max-[23rem]:min-w-10">
        <span aria-hidden="true" className="text-xs @max-xl:hidden">
          Size
        </span>
        <Slider label="Brush size" min={6} max={160} value={brush.size} onValueChange={(size) => onChange({ ...brush, size: size as number })} />
      </div>
      <Button onClick={onDone}>Done</Button>
    </ActionBar>
  )
}
