import { Button } from '@/components/ui/button'
import { Progress } from '@/components/ui/progress'
import type { Run } from './useCutout'

interface Props {
  run: Run
  /** The model found nothing, and nothing was brushed by hand yet. */
  empty: boolean
  onCancel(): void
  onRetry(): void
}

const megabytes = (bytes: number) => (bytes / 1_000_000).toFixed(1)

/** What the stage says about the cutout, without getting in the way of the photo. */
export function CutoutStatus({ run, empty, onCancel, onRetry }: Props) {
  if (run.status === 'idle' && !empty) return null
  const downloading = run.status === 'running' && run.total !== undefined && run.received! < run.total
  return (
    <div
      data-testid="cutout-status"
      className="absolute inset-x-3 top-12 z-10 mx-auto flex w-fit max-w-sm flex-col gap-1.5 rounded-xl border bg-background px-3 py-2 text-xs shadow-sm short:top-10"
    >
      <div className="flex items-center gap-3">
        <p role={run.status === 'failed' ? 'alert' : undefined}>
          {run.status === 'running' && (downloading ? 'Downloading the cutout model' : 'Cutting out the person…')}
          {run.status === 'cancelled' && 'The cutout was cancelled.'}
          {run.status === 'failed' && (run.download ? 'The model could not be downloaded.' : `The cutout failed. ${run.reason}`)}
          {run.status === 'idle' && 'No subject found. Refine the cutout by hand or choose another model.'}
        </p>
        {run.status === 'running' && (
          <Button variant="ghost" onClick={onCancel}>
            Cancel
          </Button>
        )}
        {(run.status === 'failed' || run.status === 'cancelled') && (
          <Button variant="outline" onClick={onRetry}>
            Try again
          </Button>
        )}
      </div>
      {downloading && (
        <>
          <Progress label="Model download" value={run.received!} max={run.total!} />
          <p className="text-muted-foreground tabular-nums">
            {megabytes(run.received!)} of {megabytes(run.total!)} MB
          </p>
        </>
      )}
    </div>
  )
}
