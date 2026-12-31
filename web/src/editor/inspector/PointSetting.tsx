import { createContext, useContext, useEffect, useRef, useState, type PointerEvent } from 'react'
import { Input } from '@/components/ui/input'
import type { Place } from '../../engine'
import { drawPhoto, turnedSize } from '../frame/turn'
import type { EditorPhoto } from '../photo'
import { Field } from './Field'
import { HistogramPhoto } from './histogram'
import { placeText, share, stepped } from './place'
import { CancelChange, useDragged } from './useDragged'

/** The small copy of the open photo, which the pads are drawn with. */
export const PadPhoto = createContext<EditorPhoto | undefined>(undefined)

/** Each small copy as a bitmap, made once for every pad that shows it. */
const bitmaps = new WeakMap<ImageData, OffscreenCanvas>()

function bitmapOf(image: ImageData): OffscreenCanvas {
  let bitmap = bitmaps.get(image)
  if (!bitmap) {
    bitmaps.set(image, (bitmap = new OffscreenCanvas(image.width, image.height)))
    bitmap.getContext('2d')!.putImageData(image, 0, 0)
  }
  return bitmap
}

interface Props {
  label: string
  /** What the place is of, which screen readers hear with its name. */
  of?: string | undefined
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
        className="box-content h-6 rounded-sm border-transparent bg-transparent px-1 py-0 text-right font-mono text-xs hover:border-input focus-visible:border-input aria-invalid:border-destructive md:text-xs dark:bg-transparent pointer-coarse:h-11"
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
export function PointSetting({ label, of, value, initial, disabled, onChange, onCommit }: Props) {
  const name = of ? `${of} ${label.toLowerCase()}` : label
  const holding = useRef<number>(undefined)
  const cancel = useContext(CancelChange)
  const dragged = useDragged(value, (next: Place) => onChange(next, true), onCommit, cancel)
  const photo = useContext(HistogramPhoto)
  const small = useContext(PadPhoto)
  const canvas = useRef<HTMLCanvasElement>(null)
  const { image, turn } = photo ?? {}
  const crop = photo?.crop ?? (image && { x: 0, y: 0, ...turnedSize(image, turn) })
  useEffect(() => {
    if (!image || !small || !crop) return
    const scale = small.image.width / image.width
    const part = { x: crop.x * scale, y: crop.y * scale, width: crop.width * scale, height: crop.height * scale }
    drawPhoto(canvas.current!, small.image, part, turn, Math.max(1, Math.round(part.width)), bitmapOf(small.image))
  }, [image, small, turn, crop?.x, crop?.y, crop?.width, crop?.height])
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

  const release = ({ pointerId }: PointerEvent) => {
    if (holding.current !== pointerId) return
    holding.current = undefined
    dragged.commit()
  }

  return (
    <Field
      label={label}
      disabled={disabled}
      onReset={value[0] === initial[0] && value[1] === initial[1] ? undefined : () => onChange(initial)}
      value={
        <span className="flex gap-2">
          <Percent label={`${name} across value`} axis="X" value={x} disabled={disabled} onEnter={typed(0)} />
          <Percent label={`${name} down value`} axis="Y" value={y} disabled={disabled} onEnter={typed(1)} />
        </span>
      }
    >
      <div
        role="slider"
        tabIndex={disabled ? -1 : 0}
        aria-label={name}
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
          if (holding.current !== undefined) return
          holding.current = event.pointerId
          event.currentTarget.focus()
          event.currentTarget.setPointerCapture(event.pointerId)
          dragged.change(at(event))
        }}
        onPointerMove={(event) => holding.current === event.pointerId && dragged.change(at(event))}
        onPointerUp={release}
        onPointerCancel={release}
        onLostPointerCapture={release}
        onKeyDown={(event) => {
          if (event.key === 'Escape' && (holding.current !== undefined || dragged.active)) {
            event.preventDefault()
            event.stopPropagation()
            holding.current = undefined
            return dragged.cancel()
          }
          const next = stepped(dragged.value, event)
          if (!next || event.ctrlKey || event.metaKey || event.altKey) return
          event.preventDefault()
          dragged.change(next)
        }}
        // A run of arrow presses is one step, which ends when the key is let go.
        onKeyUp={(event) => event.key.startsWith('Arrow') && holding.current === undefined && dragged.commit()}
        onBlur={() => dragged.active && holding.current === undefined && dragged.commit()}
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
