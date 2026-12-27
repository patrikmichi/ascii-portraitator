import { BookmarkPlusIcon, DownloadIcon, UploadIcon, ShuffleIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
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
  return (
    <div className="flex max-w-[calc(100%-1rem)] items-center gap-1 medium:gap-0.5 self-center rounded-[0.875rem] border bg-background p-1.5 shadow-lg">
      <Button variant="ghost" className="hidden text-foreground short:inline-flex" aria-expanded={looksOpen} onClick={onLooks}>
        Looks
      </Button>
      <Button variant="ghost" className="text-foreground medium:px-2 narrow:px-2.5" onClick={onOpen}>
        <UploadIcon />
        <span className="medium:sr-only narrow:sr-only short:sr-only">Open photo</span>
      </Button>
      <div role="group" aria-label="Sample portraits" className="flex gap-1 narrow:hidden short:hidden">
        {samples.map((sample) => (
          <button
            key={sample.id}
            type="button"
            aria-label={`Sample portrait: ${sample.description}`}
            aria-pressed={name === sample.name}
            title={sample.description}
            className="size-(--control) rounded-lg p-0.5 transition-opacity hover:opacity-80 aria-pressed:ring-2 aria-pressed:ring-foreground aria-pressed:ring-inset"
            onClick={() => onSample(sample)}
          >
            <img src={sampleUrl(sample)} alt="" className="size-full rounded-md object-cover object-[50%_25%]" />
          </button>
        ))}
      </div>
      <span aria-hidden="true" className="mx-1 h-5.5 w-px medium:mx-0.5 shrink-0 bg-border" />
      <Button variant="ghost" className="text-foreground medium:gap-1.5 medium:px-1.5" onClick={onShuffle}>
        <ShuffleIcon />
        Shuffle
      </Button>
      <Button variant="ghost" className="text-foreground medium:px-2 narrow:px-2.5" disabled={!name} onClick={onSave}>
        <BookmarkPlusIcon />
        <span className="medium:sr-only narrow:sr-only short:sr-only">Save look</span>
      </Button>
      <Button className="medium:px-2 narrow:px-2.5" disabled={!onExport} title={`Export (${modifier}+E)`} onClick={onExport}>
        <DownloadIcon />
        Export
      </Button>
    </div>
  )
}
