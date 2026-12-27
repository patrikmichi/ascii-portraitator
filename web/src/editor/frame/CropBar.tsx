import { ArrowLeftRightIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Separator } from '@/components/ui/separator'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { ActionBar } from '../ActionBar'
import { ChipRow } from '../ChipRow'
import { IconButton } from '../IconButton'
import { aspects, reshaped, swapped, type Frame, type FrameAspect } from './crop'

interface Props {
  image: { width: number; height: number }
  frame: Frame
  /** Without a frame the whole photo is taken. */
  onChange(frame: Frame | undefined): void
  onDone(): void
  onCancel(): void
}

/** The shapes of the crop, in one line that scrolls, with Cancel and Done always in sight. */
export function CropBar({ image, frame, onChange, onDone, onCancel }: Props) {
  return (
    <ActionBar role="group" aria-label="Crop" className="min-w-0">
      {/* Too narrow for a line of shapes, the bar offers them in a list. */}
      <Select items={aspects} value={frame.aspect} onValueChange={(next) => onChange(reshaped(frame, image, next as FrameAspect))}>
        <SelectTrigger aria-label="Aspect ratio" className="hidden min-w-0 medium:flex narrow:flex">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {aspects.map(({ value, label }) => (
            <SelectItem key={value} value={value}>
              {label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <ChipRow chosen={frame.aspect} className="medium:hidden narrow:hidden">
        <ToggleGroup
          aria-label="Aspect ratio"
          spacing={0.5}
          className="w-max flex-nowrap"
          value={[frame.aspect]}
          onValueChange={(next) => next[0] && onChange(reshaped(frame, image, next[0] as FrameAspect))}
        >
          {aspects.map(({ value, label, short }) => (
            <ToggleGroupItem key={value} value={value} aria-label={label} className="h-(--control) shrink-0 rounded-md px-2.5 text-muted-foreground aria-pressed:bg-muted aria-pressed:text-foreground">
              {short}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </ChipRow>
      <IconButton label="Swap portrait and landscape" disabled={frame.aspect === '1:1'} onClick={() => onChange(swapped(frame, image))}>
        <ArrowLeftRightIcon />
      </IconButton>
      <Separator orientation="vertical" className="mx-1 h-5 data-vertical:self-center" />
      <Button variant="ghost" className="shrink-0 narrow:px-2" onClick={onCancel}>
        Cancel
      </Button>
      <Button className="shrink-0 narrow:px-2.5" onClick={onDone}>
        Done
      </Button>
    </ActionBar>
  )
}
