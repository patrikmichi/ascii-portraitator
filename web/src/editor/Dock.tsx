import { BookmarkPlusIcon, DownloadIcon, ImagesIcon, LayoutGridIcon, ShuffleIcon, UploadIcon } from 'lucide-react'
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

/** On the narrowest stage the buttons close up. */
const tight = '@max-[23rem]:px-2'

/** The actions on the photo, under the artwork. */
export function Dock(props: DockProps) {
  const { name, looksOpen, onLooks, onOpen, onSample, onShuffle, onSave, onExport } = props
  const [samplesOpen, setSamplesOpen] = useState(false)
  return (
    <ActionBar className="@max-[23rem]:gap-0 @max-[23rem]:p-1">
      <Button variant="ghost" className={`hidden text-foreground short:inline-flex ${tight}`} aria-expanded={looksOpen} data-looks-toggle onClick={onLooks}>
        <LayoutGridIcon className="hidden @max-[23rem]:block" />
        <span className="@max-[23rem]:sr-only">Looks</span>
      </Button>
      <Button variant="ghost" className={`text-foreground @max-2xl:px-2.5 ${tight}`} onClick={onOpen}>
        <UploadIcon />
        <span className="@max-2xl:sr-only">Open photo</span>
      </Button>
      <Popover open={samplesOpen} onOpenChange={setSamplesOpen}>
        <PopoverTrigger render={<Button variant="ghost" className={`text-foreground @max-2xl:px-2.5 ${tight}`} />}>
          <ImagesIcon />
          <span className="@max-2xl:sr-only">Samples</span>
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
      <span aria-hidden="true" className="mx-1 h-5.5 w-px shrink-0 bg-border @max-2xl:mx-0.5" />
      <Button variant="ghost" className={`text-foreground @max-md:px-2.5 ${tight}`} onClick={onShuffle}>
        <ShuffleIcon />
        <span className="@max-md:sr-only">Shuffle</span>
      </Button>
      <Button variant="ghost" className={`text-foreground @max-2xl:px-2.5 ${tight}`} disabled={!name} onClick={onSave}>
        <BookmarkPlusIcon />
        <span className="@max-2xl:sr-only">Save look</span>
      </Button>
      <Tooltip>
        <TooltipTrigger render={<Button className={`@max-md:px-2.5 ${tight}`} disabled={!onExport} onClick={onExport} />}>
          <DownloadIcon />
          <span className="@max-[23rem]:sr-only">Export</span>
        </TooltipTrigger>
        <TooltipContent>{`Export (${modifier}+E)`}</TooltipContent>
      </Tooltip>
    </ActionBar>
  )
}
