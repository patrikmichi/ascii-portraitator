import { BookmarkPlusIcon, DownloadIcon, ImagesIcon, ShuffleIcon, UploadIcon } from 'lucide-react'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { ActionBar } from './ActionBar'
import { samples, sampleUrl, type Sample } from './samples'
import { modifier } from './shortcuts'

export interface DockProps {
  /** The name of the open photo. */
  name: string | undefined
  looksOpen: boolean
  onLooks(): void
  onOpen(): void
  onSample(sample: Sample): void
  onShuffle(): void
  onSave(): void
  /** Absent while there is no picture to export. */
  onExport: (() => void) | undefined
}

/** The actions on the photo, under the artwork. */
export function Dock(props: DockProps) {
  const { name, looksOpen, onLooks, onOpen, onSample, onShuffle, onSave, onExport } = props
  const [samplesOpen, setSamplesOpen] = useState(false)
  return (
    <ActionBar>
      <Button variant="ghost" className="hidden text-foreground short:inline-flex" aria-expanded={looksOpen} data-looks-toggle onClick={onLooks}>
        Looks
      </Button>
      <Button variant="ghost" className="text-foreground medium:px-2 narrow:px-2.5" onClick={onOpen}>
        <UploadIcon />
        <span className="medium:sr-only narrow:sr-only short:sr-only">Open photo</span>
      </Button>
      <Popover open={samplesOpen} onOpenChange={setSamplesOpen}>
        <PopoverTrigger render={<Button variant="ghost" className="text-foreground medium:px-2 narrow:px-2.5" />}>
          <ImagesIcon />
          <span className="medium:sr-only narrow:sr-only short:sr-only">Samples</span>
        </PopoverTrigger>
        <PopoverContent side="top" sideOffset={10} aria-label="Sample portraits" className="w-auto flex-row gap-2">
          {samples.map((sample) => (
            <Tooltip key={sample.id}>
              <TooltipTrigger
                render={
                  <button
                    type="button"
                    aria-label={`Sample portrait: ${sample.description}`}
                    aria-pressed={name === sample.name}
                    className="size-18 overflow-hidden rounded-md transition-opacity hover:opacity-80 aria-pressed:ring-2 aria-pressed:ring-foreground aria-pressed:ring-offset-2 aria-pressed:ring-offset-popover"
                    onClick={() => {
                      setSamplesOpen(false)
                      onSample(sample)
                    }}
                  />
                }
              >
                <img src={sampleUrl(sample)} alt="" className="size-full object-cover object-[50%_25%]" />
              </TooltipTrigger>
              <TooltipContent>{sample.description}</TooltipContent>
            </Tooltip>
          ))}
        </PopoverContent>
      </Popover>
      <span aria-hidden="true" className="mx-1 h-5.5 w-px medium:mx-0.5 shrink-0 bg-border" />
      <Button variant="ghost" className="text-foreground medium:gap-1.5 medium:px-1.5 max-[400px]:px-2.5" onClick={onShuffle}>
        <ShuffleIcon />
        <span className="max-[400px]:sr-only">Shuffle</span>
      </Button>
      <Button variant="ghost" className="text-foreground medium:px-2 narrow:px-2.5" disabled={!name} onClick={onSave}>
        <BookmarkPlusIcon />
        <span className="medium:sr-only narrow:sr-only short:sr-only">Save look</span>
      </Button>
      <Tooltip>
        <TooltipTrigger render={<Button className="medium:px-2 narrow:px-2.5" disabled={!onExport} onClick={onExport} />}>
          <DownloadIcon />
          Export
        </TooltipTrigger>
        <TooltipContent>{`Export (${modifier}+E)`}</TooltipContent>
      </Tooltip>
    </ActionBar>
  )
}
