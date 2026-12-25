import { UploadIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { samples, sampleUrl, type Sample } from './samples'

export interface DropProps {
  opening: boolean
  problem: string
  dragging: boolean
  onOpen(): void
  onSample(sample: Sample): void
}

/** The first screen: ways to open a photo. */
export function DropArea({ opening, problem, dragging, onOpen, onSample }: DropProps) {
  return (
    <div className="flex size-full overflow-y-auto p-3 min-[761px]:p-6">
      <div className="m-auto flex w-full max-w-xl flex-col items-center gap-2 min-[761px]:gap-4">
      <div
        data-testid="drop-area"
        className={`flex w-full flex-col items-center gap-3 rounded-xl border p-3 text-center transition-colors min-[761px]:gap-6 min-[761px]:p-10 ${
          dragging ? 'border-solid border-foreground bg-accent' : 'border-dashed border-input'
        }`}
      >
        <UploadIcon aria-hidden="true" className="size-8 text-muted-foreground narrow:hidden short:hidden" />
        <p className="text-base font-medium min-[761px]:text-xl" role="status">
          {opening ? 'Opening photo…' : 'Drop a photo here'}
        </p>
        <div className="flex flex-col items-center gap-2">
          <Button onClick={onOpen}>
            <UploadIcon />
            Open photo
          </Button>
          <p className="text-xs text-muted-foreground">or paste from the clipboard</p>
        </div>
        {problem && (
          <p role="alert" className="text-xs text-destructive">
            {problem}
          </p>
        )}
        <div className="flex flex-col items-center gap-2 min-[761px]:border-t min-[761px]:pt-5 min-[761px]:self-stretch">
          <p className="text-xs text-muted-foreground">Or try a sample</p>
          <ul className="flex gap-2 min-[761px]:gap-3">
            {samples.map((sample) => (
              <li key={sample.id}>
                <button
                  type="button"
                  aria-label={`Sample portrait: ${sample.description}`}
                  className="block size-14 overflow-hidden rounded-lg border transition-opacity hover:opacity-80 active:opacity-70 min-[761px]:size-20"
                  onClick={() => onSample(sample)}
                >
                  <img src={sampleUrl(sample)} alt="" className="size-full object-cover object-[50%_25%]" />
                </button>
              </li>
            ))}
          </ul>
        </div>
      </div>
      <p className="text-xs text-muted-foreground">Your photo stays on this device.</p>
      </div>
    </div>
  )
}
