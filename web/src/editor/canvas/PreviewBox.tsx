import { LoaderCircleIcon } from 'lucide-react'
import { useCallback, useContext, useEffect, useRef, useSyncExternalStore, type CSSProperties } from 'react'
import { Button } from '@/components/ui/button'
import { paint, type Picture } from '../bitmaps'
import { CardContext } from './context'
import type { Preview } from './previewStore'

export function usePreview(id: string): Preview {
  const { previews } = useContext(CardContext)!
  const subscribe = useCallback((listener: () => void) => previews.subscribe(id, listener), [previews, id])
  return useSyncExternalStore(subscribe, () => previews.get(id))
}

export function Painted({ picture, label, className, style }: { picture: Picture; label: string; className: string; style?: CSSProperties }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    // One that was let go has no size, and what the canvas shows of it stays.
    if (picture.width) paint(canvas.current!, picture)
  }, [picture])
  return <canvas ref={canvas} role="img" aria-label={label} className={className} style={style} />
}

const fill = 'absolute inset-0 size-full object-contain'

/** Over the last picture, and late, so that quick changes do not make it flicker. */
function Busy({ busy }: { busy: boolean }) {
  return (
    <div
      aria-hidden="true"
      className={`pointer-events-none absolute inset-0 flex items-center justify-center bg-card/60 transition-opacity duration-150 ${busy ? 'opacity-100 delay-150' : 'opacity-0'}`}
    >
      {busy && <LoaderCircleIcon className="size-6 animate-spin text-muted-foreground" />}
    </div>
  )
}

function Said({ children }: { children: string }) {
  return <p className="absolute inset-0 flex items-center justify-center bg-card/85 p-2 text-center text-xs">{children}</p>
}

export function PreviewBox({ id, name }: { id: string; name: string }) {
  const { box, retry } = useContext(CardContext)!
  const { picture, need, problem, busy } = usePreview(id)
  return (
    <div data-testid="preview" aria-busy={busy} className="relative mx-auto overflow-hidden rounded-md bg-muted" style={box}>
      {picture && <Painted picture={picture} label={`Preview of ${name}`} className={fill} />}
      <Busy busy={busy} />
      {need && <Said>{need}</Said>}
      {problem && (
        <div role="alert" className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-card/85 p-2 text-center text-xs">
          <p>{`This could not be drawn. ${problem}`}</p>
          <Button variant="outline" className="nodrag nopan nokey" onClick={() => retry(id)}>
            Try again
          </Button>
        </div>
      )}
    </div>
  )
}

/** Two pictures with a divider between them: the left one up to `at`, the right one from there. */
export function CompareBox({ left, right, at, need, name }: { left: string | null; right: string | null; at: number; need: string | undefined; name: string }) {
  const { box } = useContext(CardContext)!
  const first = usePreview(left ?? '')
  const second = usePreview(right ?? '')
  const missing = need ?? first.need ?? second.need
  const busy = !missing && (first.busy || second.busy)
  return (
    <div data-testid="preview" aria-busy={busy} className="relative mx-auto overflow-hidden rounded-md bg-muted" style={box}>
      {!missing && second.picture && <Painted picture={second.picture} label={`Right side of ${name}`} className={fill} style={{ clipPath: `inset(0 0 0 ${at * 100}%)` }} />}
      {!missing && first.picture && <Painted picture={first.picture} label={`Left side of ${name}`} className={fill} style={{ clipPath: `inset(0 ${100 - at * 100}% 0 0)` }} />}
      {!missing && <span aria-hidden="true" className="absolute inset-y-0 w-0.5 bg-foreground" style={{ left: `${at * 100}%` }} />}
      <Busy busy={busy} />
      {missing && <Said>{missing}</Said>}
    </div>
  )
}
