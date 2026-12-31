import { useContext, useEffect, useRef, useState, type PointerEvent } from 'react'
import { Input } from '@/components/ui/input'
import type { Place } from '../../engine'
import { drawPhoto, turnedSize } from '../frame/turn'
import { Field } from './Field'
import { HistogramPhoto } from './histogram'
import { placeText, share, stepped } from './place'
import { useDragged } from './useDragged'

/** Enough for the pad on a dense screen. */
const padWidth = 480

interface Props {
  label: string
  value: Place
  initial: Place
  disabled?: boolean | undefined
  onChange(value: Place, transient?: boolean): void
  onCommit(): void
}

/** One of the two numbers of a place, in percent. */
function Percent({ label, axis, value, disabled, onEnter }: { label: string; axis: string; value: number; disabled?: boolean | undefined; onEnter(value: number): boolean }) {
  const [draft, setDraft] = useState<string>()
  const [wrong, setWrong] = useState(false)
  const shown = draft ?? String(Math.round(value * 1000) / 10)
  const discard = () => {
    setDraft(undefined)
    setWrong(false)
  }
  const enter = () => {
    if (draft === undefined) return
    const typed = Number(draft.trim().replace(',', '.'))
    if (!draft.trim() || !onEnter(typed / 100)) return setWrong(true)
    discard()
  }
  return (
    <label className="flex items-center gap-1 font-mono text-xs tabular-nums">
      <span aria-hidden="true" className="text-muted-foreground">
        {axis}
      </span>
      <Input
        type="text"
        inputMode="decimal"
        aria-label={label}
        aria-invalid={wrong}
        title={wrong ? 'Enter a number from 0 to 100.' : undefined}
        disabled={disabled}
        value={shown}
        style={{ width: `${Math.max(shown.length, 2)}ch` }}
        className="box-content h-6 rounded-sm border-transparent bg-transparent px-1 py-0 text-right font-mono text-xs hover:border-input focus-visible:border-input aria-invalid:border-destructive md:text-xs dark:bg-transparent pointer-coarse:h-9"
        onChange={(event) => setDraft(event.target.value)}
        onBlur={enter}
        onKeyDown={(event) => {
          if (event.key === 'Enter') enter()
          if (event.key === 'Escape') discard()
        }}
      />
      <span className="text-muted-foreground">%</span>
    </label>
  )
}

/** A place in the picture: a small pad with the photo in it, and two numbers. A drag on the pad is one change. */
export function PointSetting({ label, value, initial, disabled, onChange, onCommit }: Props) {
  const dragged = useDragged(value, (next: Place) => onChange(next, true), onCommit)
  const photo = useContext(HistogramPhoto)
  const canvas = useRef<HTMLCanvasElement>(null)
  const { image, turn } = photo ?? {}
  const crop = photo?.crop ?? (image && { x: 0, y: 0, ...turnedSize(image, turn) })
  useEffect(() => {
    if (image && crop) drawPhoto(canvas.current!, image, crop, turn, Math.min(padWidth, Math.round(crop.width)))
  }, [image, turn, crop?.x, crop?.y, crop?.width, crop?.height])
  const ratio = crop ? crop.width / crop.height : 1
  const [x, y] = dragged.value

  const at = (event: PointerEvent): Place => {
    const { left, top, width, height } = event.currentTarget.getBoundingClientRect()
    return [share((event.clientX - left) / width), share((event.clientY - top) / height)]
  }
  const typed = (axis: 0 | 1) => (next: number) => {
    if (!(next >= 0 && next <= 1)) return false
    if (next !== value[axis]) onChange(axis ? [value[0], next] : [next, value[1]])
    return true
  }

  return (
    <Field
      label={label}
      disabled={disabled}
      onReset={value[0] === initial[0] && value[1] === initial[1] ? undefined : () => onChange(initial)}
      value={
        <span className="flex gap-2">
          <Percent label={`${label} across value`} axis="X" value={x} disabled={disabled} onEnter={typed(0)} />
          <Percent label={`${label} down value`} axis="Y" value={y} disabled={disabled} onEnter={typed(1)} />
        </span>
      }
    >
      <div
        role="slider"
        tabIndex={disabled ? -1 : 0}
        aria-label={label}
        aria-disabled={disabled}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(x * 100)}
        aria-valuetext={placeText(dragged.value)}
        data-testid="pad"
        className="relative mx-auto max-w-full cursor-crosshair touch-none rounded-md bg-muted outline-offset-2 focus-visible:outline-2 focus-visible:outline-ring aria-disabled:pointer-events-none aria-disabled:opacity-50"
        style={{ aspectRatio: ratio, width: `${ratio * 9}rem` }}
        onPointerDown={(event) => {
          if (event.button !== 0) return
          event.preventDefault()
          event.currentTarget.focus()
          event.currentTarget.setPointerCapture(event.pointerId)
          dragged.change(at(event))
        }}
        onPointerMove={(event) => event.currentTarget.hasPointerCapture(event.pointerId) && dragged.change(at(event))}
        onPointerUp={dragged.commit}
        onPointerCancel={dragged.commit}
        onKeyDown={(event) => {
          const next = stepped(dragged.value, event)
          if (!next || event.ctrlKey || event.metaKey || event.altKey) return
          event.preventDefault()
          dragged.change(next)
        }}
        // A run of arrow presses is one step, which ends when the key is let go.
        onKeyUp={(event) => event.key.startsWith('Arrow') && dragged.commit()}
        onBlur={() => dragged.active && dragged.commit()}
      >
        <canvas ref={canvas} aria-hidden="true" className={`size-full rounded-md ${image ? '' : 'invisible'}`} />
        <span
          className="pointer-events-none absolute size-3.5 -translate-1/2 rounded-full border-2 border-white bg-black shadow-[0_0_0_1px_rgb(0_0_0/0.6)]"
          style={{ left: `${x * 100}%`, top: `${y * 100}%` }}
        />
      </div>
    </Field>
  )
}
