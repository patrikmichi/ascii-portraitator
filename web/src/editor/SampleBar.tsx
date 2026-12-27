import { XIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { IconButton } from './IconButton'

/** Says that the picture on the stage is a sample, and how to put one's own there. */
export function SampleBar({ onOpen, onClose }: { onOpen(): void; onClose(): void }) {
  return (
    <div role="note" className="@container relative flex shrink-0 items-center gap-3 border-b bg-card py-1.5 pr-2 pl-4 text-xs before:absolute before:inset-y-0 before:right-full before:-bottom-px before:w-(--gallery) before:border-b before:border-border before:bg-card narrow:before:hidden short:before:hidden">
      <p data-slide="shift" className="min-w-0 text-muted-foreground">
        <span className="text-foreground">This is a sample.</span> <span className="@max-2xl:hidden">Drop your photo anywhere, or paste it. </span><span className="@max-sm:hidden">It stays on this device.</span>
      </p>
      <Button className="ml-auto h-8 shrink-0" onClick={onOpen}>
        Open photo
      </Button>
      <IconButton label="Close" size="icon-xs" onClick={onClose}>
        <XIcon />
      </IconButton>
    </div>
  )
}
