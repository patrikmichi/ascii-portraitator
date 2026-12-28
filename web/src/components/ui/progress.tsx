import { Progress as ProgressPrimitive } from '@base-ui/react/progress'

function Progress({ label, ...props }: ProgressPrimitive.Root.Props & { label: string }) {
  return (
    <ProgressPrimitive.Root aria-label={label} data-slot="progress" {...props}>
      <ProgressPrimitive.Track className="h-1 w-full overflow-hidden rounded-full bg-border">
        <ProgressPrimitive.Indicator className="h-full bg-primary" />
      </ProgressPrimitive.Track>
    </ProgressPrimitive.Root>
  )
}

export { Progress }
