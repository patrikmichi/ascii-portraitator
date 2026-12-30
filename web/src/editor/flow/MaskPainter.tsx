/** Paints the shape of a mask over the picture it is part of, by pointer or by keys. */
import { useCallback, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { Button } from '@/components/ui/button'
import { brushRadius, mostPoints, mostStrokes, type ShapeStroke } from '../../engine'
import { exportSize } from '../../export'
import { NumberSetting } from '../inspector/NumberSetting'
import { SwitchSetting } from '../inspector/SwitchSetting'
import { useFlow } from './context'
import { Painted } from './nodes'

const rounded = (value: number) => Math.round(Math.min(1, Math.max(0, value)) * 10_000) / 10_000

/** How far one press of an arrow moves, as a share of the side. */
const step = { small: 0.02, large: 0.1 }

const moves: Record<string, readonly [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }

interface Props {
  merge: number
  strokes: readonly ShapeStroke[]
  name: string
  onChange(strokes: readonly ShapeStroke[]): void
}

export function MaskPainter({ merge, strokes, name, onChange }: Props) {
  const { photo, previews, attach, disabled } = useFlow()
  const [radius, setRadius] = useState(0.06)
  const [erase, setErase] = useState(false)
  /** The stroke under the pointer, which the document gets when it is let go. */
  const [drawing, setDrawing] = useState<ShapeStroke>()
  const [cursor, setCursor] = useState<readonly [number, number]>()
  const show = useCallback((canvas: HTMLCanvasElement) => attach(merge, canvas), [attach, merge])
  const size = photo && exportSize('original', photo)
  if (!size) return null
  const longer = Math.max(size.width, size.height)
  const [width, height] = [(100 * size.width) / longer, (100 * size.height) / longer]
  const full = strokes.length >= mostStrokes || strokes.reduce((sum, each) => sum + each.points.length / 2, 0) >= mostPoints
  const room = mostPoints - strokes.reduce((sum, each) => sum + each.points.length / 2, 0)

  const at = (event: PointerEvent<SVGSVGElement>): readonly [number, number] => {
    const box = event.currentTarget.getBoundingClientRect()
    return [rounded((event.clientX - box.left) / box.width), rounded((event.clientY - box.top) / box.height)]
  }
  const paint = (points: readonly number[]) => onChange([...strokes, { erase, radius, points }])

  const press = (event: KeyboardEvent) => {
    const move = moves[event.key]
    const [x, y] = cursor ?? [0.5, 0.5]
    if (move) {
      const by = event.shiftKey ? step.large : step.small
      setCursor([rounded(x + move[0] * by), rounded(y + move[1] * by)])
    } else if (event.key === ' ' || event.key === 'Enter') {
      if (!full) paint([x, y])
    } else return
    event.preventDefault()
    event.stopPropagation()
  }

  const line = (stroke: ShapeStroke, key: number) => {
    const points = stroke.points.reduce<string[]>((all, value, i) => (i % 2 ? all : [...all, `${value * width},${stroke.points[i + 1]! * height}`]), [])
    return (
      <polyline
        key={key}
        // A single point is a line to itself, which its round ends make a dot.
        points={points.length > 1 ? points.join(' ') : `${points[0]} ${points[0]}`}
        fill="none"
        stroke={stroke.erase ? '#000000' : '#ffffff'}
        strokeOpacity={0.45}
        strokeWidth={stroke.radius * 200}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    )
  }

  const preview = previews.get(merge)?.picture
  return (
    <>
      <div
        tabIndex={disabled ? -1 : 0}
        role="application"
        aria-label={`Paint the mask of ${name.toLowerCase()}. Arrows move the brush, Space paints.`}
        className="relative w-full overflow-hidden rounded-md bg-muted outline-offset-2 focus-visible:outline-2 focus-visible:outline-ring"
        style={{ aspectRatio: `${size.width} / ${size.height}` }}
        onKeyDown={press}
        onFocus={(event) => event.target.matches(':focus-visible') && setCursor((now) => now ?? [0.5, 0.5])}
        onBlur={() => setCursor(undefined)}
      >
        {preview && <Painted picture={preview} label={`Preview to paint on, ${name}`} className="absolute inset-0 size-full" attach={show} />}
        <svg
          data-testid="painter"
          viewBox={`0 0 ${width} ${height}`}
          preserveAspectRatio="none"
          className="absolute inset-0 size-full cursor-crosshair touch-none"
          onPointerDown={(event) => {
            if (event.button || disabled || full) return
            event.currentTarget.setPointerCapture(event.pointerId)
            setDrawing({ erase, radius, points: at(event) })
          }}
          onPointerMove={(event) => {
            if (!drawing || drawing.points.length / 2 >= room) return
            const [x, y] = at(event)
            const [lastX, lastY] = drawing.points.slice(-2) as [number, number]
            if (Math.hypot((x - lastX) * width, (y - lastY) * height) < radius * 25) return
            setDrawing({ ...drawing, points: [...drawing.points, x, y] })
          }}
          onPointerUp={() => {
            if (drawing) paint(drawing.points)
            setDrawing(undefined)
          }}
          onPointerCancel={() => setDrawing(undefined)}
        >
          {strokes.map(line)}
          {drawing && line(drawing, strokes.length)}
          {cursor && <circle cx={cursor[0] * width} cy={cursor[1] * height} r={radius * 100} fill="none" stroke="#ffffff" strokeWidth={1} />}
        </svg>
      </div>
      {full && (
        <p role="status" className="text-xs text-muted-foreground">
          The shape is full. Clear it to paint again.
        </p>
      )}
      <NumberSetting
        label="Brush size"
        id="radius"
        value={radius}
        initial={0.06}
        min={brushRadius.min}
        max={0.25}
        step={0.002}
        disabled={disabled}
        onChange={setRadius}
        onCommit={() => {}}
      />
      <SwitchSetting label="Erase" checked={erase} disabled={disabled} onChange={setErase} />
      <Button variant="outline" disabled={disabled || !strokes.length} onClick={() => onChange([])}>
        Clear shape
      </Button>
    </>
  )
}
