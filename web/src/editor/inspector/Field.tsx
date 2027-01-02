import { RotateCcwIcon } from 'lucide-react'
import { useId, type ReactNode, type Ref } from 'react'
import { IconButton } from '../IconButton'

interface Props {
  /** The whole setting, for what opens beside it. */
  ref?: Ref<HTMLDivElement> | undefined
  label: string
  /** Present when the value differs from its default. */
  onReset?: (() => void) | undefined
  disabled?: boolean | undefined
  error?: string | undefined
  /** Shown at the end of the label's line. */
  value?: ReactNode
  /** The control, below the label's line. */
  children?: ReactNode | ((ids: { label: string; error: string | undefined }) => ReactNode)
}

/** A setting: its name, a way back to the default, and its control. */
export function Field({ ref, label, onReset, disabled, error, value, children }: Props) {
  const id = useId()
  const labelId = `${id}label`
  const errorId = error ? `${id}error` : undefined
  return (
    <div ref={ref} className="flex flex-col gap-0.5">
      <div className="flex min-h-7 items-center gap-1">
        <span id={labelId} className="min-w-0 text-xs text-muted-foreground">
          {label}
        </span>
        {onReset && (
          <IconButton label={`Reset ${label}`} hint="Reset" size="icon-xs" className="pointer-coarse:size-11" disabled={disabled} onClick={onReset}>
            <RotateCcwIcon />
          </IconButton>
        )}
        <span className="ml-auto flex shrink-0 items-center pl-2">{value}</span>
      </div>
      {typeof children === 'function' ? children({ label: labelId, error: errorId }) : children}
      {error && (
        <p id={errorId} role="alert" className="text-xs text-destructive">
          {error}
        </p>
      )}
    </div>
  )
}
