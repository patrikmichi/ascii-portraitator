import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { Button } from '@/components/ui/button'
import { moved, resized, type Corner, type Frame } from './crop'

interface Props {
  image: ImageData
  frame: Frame
  /** The stage's size. */
  box: { width: number; height: number }
  onChange(frame: Frame): void
  onDone(): void
  onCancel(): void
}

/** Room around the photo and the frame, for the handles. */
const margin = 24

const corners: readonly { corner: Corner; label: string; className: string }[] = [
  { corner: 'nw', label: 'top left', className: 'top-0 left-0 cursor-nwse-resize' },
  { corner: 'ne', label: 'top right', className: 'top-0 left-full cursor-nesw-resize' },
  { corner: 'sw', label: 'bottom left', className: 'top-full left-0 cursor-nesw-resize' },
  { corner: 'se', label: 'bottom right', className: 'top-full left-full cursor-nwse-resize' },
]

const arrows: Record<string, readonly [number, number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
}

/** Photo pixels to stage pixels, with the photo and a frame that reaches past it both in sight. */
function fit({ crop }: Frame, image: ImageData, box: Props['box']) {
  const left = Math.min(0, crop.x)
  const top = Math.min(0, crop.y)
  const width = Math.max(image.width, crop.x + crop.width) - left
  const height = Math.max(image.height, crop.y + crop.height) - top
  const scale = Math.max(0, Math.min((box.width - 2 * margin) / width, (box.height - 2 * margin) / height))
  return { scale, x: (box.width - width * scale) / 2 - left * scale, y: (box.height - height * scale) / 2 - top * scale }
}

/** The whole photo with the crop on it, dragged by its inside and its corners. */
export function CropStage({ image, frame, box, onChange, onDone, onCancel }: Props) {
  const photo = useRef<HTMLCanvasElement>(null)
  const [drag, setDrag] = useState<{ x: number; y: number; from: Frame; corner?: Corner; layout: ReturnType<typeof fit> }>()
  // The photo stays put while the frame is dragged past it.
  const { scale, x, y } = drag?.layout ?? fit(frame, image, box)

  useEffect(() => {
    const target = photo.current!
    target.width = image.width
    target.height = image.height
    target.getContext('2d')!.putImageData(image, 0, 0)
  }, [image])

  const change = (from: Frame, corner: Corner | undefined, dx: number, dy: number) =>
    onChange(corner ? resized(from, corner, dx, dy) : moved(from, image, dx, dy))

  const start = (event: PointerEvent, corner?: Corner) => {
    if (event.button !== 0) return
    event.stopPropagation()
    event.currentTarget.setPointerCapture(event.pointerId)
    setDrag({ x: event.clientX, y: event.clientY, from: frame, ...(corner && { corner }), layout: { scale, x, y } })
  }
  const move = (event: PointerEvent) => {
    if (!drag || !event.currentTarget.hasPointerCapture(event.pointerId)) return
    change(drag.from, drag.corner, (event.clientX - drag.x) / scale, (event.clientY - drag.y) / scale)
  }
  const end = () => setDrag(undefined)
  const nudge = (event: KeyboardEvent, corner?: Corner) => {
    const arrow = arrows[event.key]
    if (!arrow) return
    event.preventDefault()
    event.stopPropagation()
    const step = frame.crop.width * (event.shiftKey ? 0.1 : 0.01)
    change(frame, corner, arrow[0] * step, arrow[1] * step)
  }
  const dragged = { onPointerMove: move, onPointerUp: end, onPointerCancel: end }

  return (
    <div className="absolute inset-0 overflow-hidden" data-testid="crop">
      <canvas
        ref={photo}
        aria-hidden="true"
        className="absolute"
        style={{ left: x, top: y, width: image.width * scale, height: image.height * scale }}
      />
      <div
        role="group"
        aria-label="Crop frame"
        aria-description="Drag or use the arrow keys to move it, and its corners to size it."
        tabIndex={0}
        autoFocus
        onKeyDown={nudge}
        onPointerDown={start}
        {...dragged}
        className="absolute cursor-move touch-none border border-white shadow-[0_0_0_9999px_rgb(0_0_0/0.6)] outline-1 outline-black/60"
        style={{ left: x + frame.crop.x * scale, top: y + frame.crop.y * scale, width: frame.crop.width * scale, height: frame.crop.height * scale }}
      >
        {[1, 2].map((third) => (
          <span key={third} aria-hidden="true">
            <span className="pointer-events-none absolute inset-y-0 w-px bg-white/45" style={{ left: `${(third * 100) / 3}%` }} />
            <span className="pointer-events-none absolute inset-x-0 h-px bg-white/45" style={{ top: `${(third * 100) / 3}%` }} />
          </span>
        ))}
        {corners.map(({ corner, label, className }) => (
          <button
            key={corner}
            type="button"
            aria-label={`Resize from the ${label}`}
            onKeyDown={(event) => nudge(event, corner)}
            onPointerDown={(event) => start(event, corner)}
            {...dragged}
            className={`absolute size-3.5 -translate-x-1/2 -translate-y-1/2 touch-none rounded-full border-2 border-white bg-black after:absolute after:-inset-3 pointer-coarse:size-5 ${className}`}
          />
        ))}
      </div>
      <div className="absolute bottom-3 left-1/2 flex -translate-x-1/2 gap-1 rounded-xl border bg-background p-1.5 shadow-lg">
        <Button variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
        <Button onClick={onDone}>Done</Button>
      </div>
    </div>
  )
}
