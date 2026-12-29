import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import type { Turn } from '../../engine'
import { moved, resized, type Frame, type Handle } from './crop'
import { Level } from './Level'
import { matrix, turnedSize } from './turn'

interface Props {
  image: ImageData
  turn: Turn | undefined
  angling: boolean
  /** In the turned picture. */
  frame: Frame
  /** The stage's size. */
  box: { width: number; height: number }
  onChange(frame: Frame): void
}

/** Room around the photo and the frame, for the handles. */
const margin = 24

const handles: readonly { handle: Handle; label: string; className: string }[] = [
  { handle: 'nw', label: 'top left', className: 'top-0 left-0 cursor-nwse-resize' },
  { handle: 'n', label: 'top', className: 'top-0 left-1/2 cursor-ns-resize' },
  { handle: 'ne', label: 'top right', className: 'top-0 left-full cursor-nesw-resize' },
  { handle: 'e', label: 'right', className: 'top-1/2 left-full cursor-ew-resize' },
  { handle: 'se', label: 'bottom right', className: 'top-full left-full cursor-nwse-resize' },
  { handle: 's', label: 'bottom', className: 'top-full left-1/2 cursor-ns-resize' },
  { handle: 'sw', label: 'bottom left', className: 'top-full left-0 cursor-nesw-resize' },
  { handle: 'w', label: 'left', className: 'top-1/2 left-0 cursor-ew-resize' },
]

const arrows: Record<string, readonly [number, number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
}

/** Photo pixels to stage pixels, with the photo and a frame that reaches past it both in sight. */
function fit({ crop }: Frame, image: { width: number; height: number }, box: Props['box']) {
  const left = Math.min(0, crop.x)
  const top = Math.min(0, crop.y)
  const width = Math.max(image.width, crop.x + crop.width) - left
  const height = Math.max(image.height, crop.y + crop.height) - top
  const scale = Math.max(0, Math.min((box.width - 2 * margin) / width, (box.height - 2 * margin) / height))
  return { scale, x: (box.width - width * scale) / 2 - left * scale, y: (box.height - height * scale) / 2 - top * scale }
}

/** The whole photo, turned, with the crop on it, dragged by its inside, its corners and, when free, its edges. */
export function CropStage({ image: pixels, turn, angling, frame, box, onChange }: Props) {
  const image = turnedSize(pixels, turn)
  const [a, b, c, d, e, f] = matrix(pixels, turn)
  const photo = useRef<HTMLCanvasElement>(null)
  const [drag, setDrag] = useState<{ x: number; y: number; from: Frame; handle?: Handle; layout: ReturnType<typeof fit> }>()
  // The photo stays put while the frame is dragged past it.
  const { scale, x, y } = drag?.layout ?? fit(frame, image, box)

  useEffect(() => {
    const target = photo.current!
    target.width = pixels.width
    target.height = pixels.height
    target.getContext('2d')!.putImageData(pixels, 0, 0)
  }, [pixels])

  const change = (from: Frame, handle: Handle | undefined, dx: number, dy: number, keep = false) =>
    onChange(handle ? resized(from, image, handle, dx, dy, keep) : moved(from, image, dx, dy))

  const start = (event: PointerEvent, handle?: Handle) => {
    if (event.button !== 0) return
    event.stopPropagation()
    event.currentTarget.setPointerCapture(event.pointerId)
    setDrag({ x: event.clientX, y: event.clientY, from: frame, ...(handle && { handle }), layout: { scale, x, y } })
  }
  const move = (event: PointerEvent) => {
    if (!drag || !event.currentTarget.hasPointerCapture(event.pointerId)) return
    change(drag.from, drag.handle, (event.clientX - drag.x) / scale, (event.clientY - drag.y) / scale, event.shiftKey)
  }
  const end = () => setDrag(undefined)
  const nudge = (event: KeyboardEvent, handle?: Handle) => {
    const arrow = arrows[event.key]
    if (!arrow) return
    event.preventDefault()
    event.stopPropagation()
    const step = frame.crop.width * (event.shiftKey ? 0.1 : 0.01)
    change(frame, handle, arrow[0] * step, arrow[1] * step)
  }
  const dragged = { onPointerMove: move, onPointerUp: end, onPointerCancel: end }

  return (
    <div className="absolute inset-0 overflow-hidden" data-testid="crop" data-unclip>
      {/* The photo and its frame move as one when the panels beside the stage do. */}
      <div className="absolute inset-0" data-slide="move">
        {/* The photo is turned by CSS, so that an angle being dragged is seen at once. */}
        <div data-slide-by className="absolute overflow-hidden" style={{ left: x, top: y, width: image.width * scale, height: image.height * scale }}>
          <canvas
            ref={photo}
            aria-hidden="true"
            className="absolute top-0 left-0 max-w-none origin-top-left"
            style={{
              width: pixels.width,
              height: pixels.height,
              transform: `matrix(${a * scale}, ${b * scale}, ${c * scale}, ${d * scale}, ${e * scale}, ${f * scale})`,
            }}
          />
          {angling && <Level />}
        </div>
        {/* What is left out is dimmed on the photo alone, so that nothing spills while the stage moves. */}
        <div aria-hidden="true" className="pointer-events-none absolute overflow-hidden" style={{ left: x, top: y, width: image.width * scale, height: image.height * scale }}>
          <div
            className="absolute shadow-[0_0_0_9999px_rgb(0_0_0/0.6)]"
            style={{ left: frame.crop.x * scale, top: frame.crop.y * scale, width: frame.crop.width * scale, height: frame.crop.height * scale }}
          />
        </div>
        <div
          role="group"
          aria-label="Crop frame"
          aria-description="Drag or use the arrow keys to move it, and its handles to size it."
          tabIndex={0}
          autoFocus
          onKeyDown={nudge}
          onPointerDown={start}
          {...dragged}
          className="absolute cursor-move touch-none border border-white outline-1 outline-black/60"
          style={{ left: x + frame.crop.x * scale, top: y + frame.crop.y * scale, width: frame.crop.width * scale, height: frame.crop.height * scale }}
        >
          {[1, 2].map((third) => (
            <span key={third} aria-hidden="true">
              <span className="pointer-events-none absolute inset-y-0 w-px bg-white/45" style={{ left: `${(third * 100) / 3}%` }} />
              <span className="pointer-events-none absolute inset-x-0 h-px bg-white/45" style={{ top: `${(third * 100) / 3}%` }} />
            </span>
          ))}
          {/* A locked shape is sized from its corners; a free one from its edges too. */}
          {handles
            .filter(({ handle }) => frame.aspect === 'free' || handle.length === 2)
            .map(({ handle, label, className }) => (
              <button
                key={handle}
                type="button"
                aria-label={`Resize from the ${label}`}
                onKeyDown={(event) => nudge(event, handle)}
                onPointerDown={(event) => start(event, handle)}
                {...dragged}
                className={`absolute size-3.5 -translate-x-1/2 -translate-y-1/2 touch-none rounded-full border-2 border-white bg-black after:absolute after:-inset-3 pointer-coarse:size-5 ${className}`}
              />
            ))}
        </div>
      </div>
    </div>
  )
}
