import { RotateCwIcon } from 'lucide-react'
import { useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import type { Font } from 'opentype.js'
import { textBox, type Text } from '../../engine'
import { useDragged } from '../inspector/useDragged'
import { textLabel } from './texts'
import { useTextFonts } from './useTextFonts'

/** The share of the picture kept free at its edges, which a text snaps to. */
const margin = 0.05
/** How near a guide, in screen pixels, a text is drawn to it. */
const pull = 6

export interface TextActions {
  onPick(index: number | undefined): void
  onPlace(index: number, part: Partial<Text>, transient?: boolean): void
  onCommit(): void
  onDelete(index: number): void
  onEdit(index: number): void
}

interface Props extends TextActions {
  texts: readonly Text[]
  chosen: number | undefined
  /** The picture's own size, which positions and sizes are shares of. */
  picture: { width: number; height: number }
}

/** The frames of the texts over the picture, by which they are picked, moved, sized and turned. */
export function TextFrames({ texts, chosen, picture, ...actions }: Props) {
  const fontOf = useTextFonts(texts)
  const [guides, setGuides] = useState<{ x?: number; y?: number }>({})
  return (
    <>
      {texts.map((text, index) => {
        const font = fontOf(text)
        return !text.hidden && font && <TextFrame key={index} {...actions} index={index} text={text} font={font} picture={picture} chosen={index === chosen} onGuides={setGuides} />
      })}
      {guides.x !== undefined && <span data-testid="guide" className="pointer-events-none absolute inset-y-0 w-px bg-sky-400" style={{ left: `${guides.x * 100}%` }} />}
      {guides.y !== undefined && <span data-testid="guide" className="pointer-events-none absolute inset-x-0 h-px bg-sky-400" style={{ top: `${guides.y * 100}%` }} />}
    </>
  )
}

interface FrameProps extends TextActions {
  index: number
  text: Text
  font: Font
  picture: { width: number; height: number }
  chosen: boolean
  onGuides(guides: { x?: number; y?: number }): void
}

type Placed = Pick<Text, 'x' | 'y' | 'size' | 'rotation'>

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value))

/** Where a text of this half extent comes to rest, and the guide it rests on. */
function snapped(at: number, half: number, length: number): [number, number?] {
  for (const [place, guide] of [[0.5, 0.5], [margin + half, margin], [1 - margin - half, 1 - margin]] as const) {
    if (Math.abs(at - place) * length < pull) return [place, guide]
  }
  return [at]
}

function TextFrame({ index, text, font, picture, chosen, onPick, onPlace, onCommit, onDelete, onEdit, onGuides }: FrameProps) {
  const dragged = useDragged<Placed>(
    { x: text.x, y: text.y, size: text.size, rotation: text.rotation },
    (next) => onPlace(index, next, true),
    onCommit,
  )
  const placed = { ...text, ...dragged.value }
  const box = textBox(placed, picture, font)
  /** The drag under way: what is moved, from where on screen, and the text as it was. */
  const drag = useRef<{ what: 'move' | 'size' | 'turn'; x: number; y: number; from: Placed; area: DOMRect }>(undefined)

  const start = (what: 'move' | 'size' | 'turn') => (event: PointerEvent<HTMLElement>) => {
    if (event.button !== 0) return
    event.stopPropagation()
    event.preventDefault()
    onPick(index)
    const frame = event.currentTarget.closest<HTMLElement>('[data-text]')!
    frame.focus()
    event.currentTarget.setPointerCapture(event.pointerId)
    drag.current = { what, x: event.clientX, y: event.clientY, from: dragged.value, area: frame.parentElement!.getBoundingClientRect() }
  }
  const move = (event: PointerEvent) => {
    const at = drag.current
    if (!at) return
    event.stopPropagation()
    const { what, from, area } = at
    const [dx, dy] = [event.clientX - at.x, event.clientY - at.y]
    if (what === 'move') {
      if (!dx && !dy) return
      // What the turned box takes up along each side of the picture.
      const xs = box.corners.map(([x]) => x)
      const ys = box.corners.map(([, y]) => y)
      const half = { x: (Math.max(...xs) - Math.min(...xs)) / 2 / picture.width, y: (Math.max(...ys) - Math.min(...ys)) / 2 / picture.height }
      const [x, guideX] = snapped(from.x + dx / area.width, half.x, area.width)
      const [y, guideY] = snapped(from.y + dy / area.height, half.y, area.height)
      onGuides({ ...(guideX !== undefined && { x: guideX }), ...(guideY !== undefined && { y: guideY }) })
      return dragged.change({ ...from, x: clamp(x, -1, 2), y: clamp(y, -1, 2) })
    }
    const center = { x: area.left + from.x * area.width, y: area.top + from.y * area.height }
    const reach = (x: number, y: number) => Math.hypot(x - center.x, y - center.y)
    if (what === 'size') return dragged.change({ ...from, size: clamp((from.size * reach(event.clientX, event.clientY)) / Math.max(1, reach(at.x, at.y)), 0.01, 1) })
    const angle = (x: number, y: number) => (Math.atan2(y - center.y, x - center.x) * 180) / Math.PI
    let rotation = ((((from.rotation + angle(event.clientX, event.clientY) - angle(at.x, at.y)) % 360) + 540) % 360) - 180
    const square = Math.round(rotation / 90) * 90
    if (Math.abs(rotation - square) < 3) rotation = square
    dragged.change({ ...from, rotation: Math.round(rotation) })
  }
  const end = () => {
    if (!drag.current) return
    drag.current = undefined
    onGuides({})
    dragged.commit()
  }
  const keys = (event: KeyboardEvent) => {
    const [dx, dy] = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key] ?? []
    if (event.ctrlKey || event.metaKey || event.altKey) return
    if (dx !== undefined) {
      const step = event.shiftKey ? 0.1 : 0.01
      const { x, y } = dragged.value
      dragged.change({ ...dragged.value, x: clamp(x + dx * step, -1, 2), y: clamp(y + dy! * step, -1, 2) })
    } else if (event.key === 'Delete' || event.key === 'Backspace') onDelete(index)
    else if (event.key === 'Enter') onEdit(index)
    else if (event.key === 'Escape') onPick(undefined)
    else return
    event.preventDefault()
    event.stopPropagation()
  }

  // A finger needs more room than the dot shows, which stands clear of the letters.
  const handle = 'absolute flex size-4 -translate-1/2 touch-none items-center justify-center pointer-coarse:size-11'
  const dot = 'pointer-events-none flex size-4 items-center justify-center rounded-full border border-sky-500 bg-white text-sky-700 shadow'
  return (
    <div
      data-text
      role="button"
      tabIndex={0}
      aria-label={`Text ${textLabel(text)}`}
      aria-pressed={chosen}
      className={`absolute touch-none cursor-move rounded-xs outline-offset-2 ${chosen ? 'border border-sky-400 shadow-[0_0_0_1px_rgb(0_0_0/0.4)]' : 'hover:border hover:border-sky-400/60'}`}
      style={{
        left: `${((box.x - box.width / 2) / picture.width) * 100}%`,
        top: `${((box.y - box.height / 2) / picture.height) * 100}%`,
        width: `${(box.width / picture.width) * 100}%`,
        height: `${(box.height / picture.height) * 100}%`,
        transform: `rotate(${box.rotation}deg)`,
      }}
      onPointerDown={start('move')}
      onPointerMove={move}
      onPointerUp={end}
      onPointerCancel={end}
      onDoubleClick={() => onEdit(index)}
      onFocus={() => onPick(index)}
      onKeyDown={keys}
      // A run of arrow presses is one step, which ends when the key is let go.
      onKeyUp={(event) => event.key.startsWith('Arrow') && dragged.commit()}
      onBlur={() => dragged.active && dragged.commit()}
    >
      {chosen && (
        <>
          <span data-testid="size-handle" className={`${handle} top-full left-full cursor-nwse-resize pointer-coarse:translate-0`} onPointerDown={start('size')}>
            <span className={dot} />
          </span>
          <span data-testid="turn-handle" className={`${handle} -top-6 left-1/2 cursor-grab pointer-coarse:-top-7`} onPointerDown={start('turn')}>
            <span className={dot}>
              <RotateCwIcon className="size-3" />
            </span>
          </span>
        </>
      )}
    </div>
  )
}
