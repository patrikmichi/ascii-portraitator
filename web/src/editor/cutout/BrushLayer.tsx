import { useEffect, useRef, useState, type PointerEvent } from 'react'
import type { Rect, Turn } from '../../engine'
import { onPhoto } from '../frame/turn'
import type { Brush } from './BrushBar'
import type { Stroke } from './mask'

interface Props {
  brush: Brush
  /** The part of the turned picture the artwork shows. */
  crop: Rect
  /** The photo and how it is turned, whose own pixels the strokes are in. */
  image: { width: number; height: number }
  turn: Turn | undefined
  onStroke(stroke: Stroke): void
}

/** Takes brush strokes over the artwork, in the photo's pixels, so that they stay put at every zoom. */
export function BrushLayer({ brush, crop, image, turn, onStroke }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const stroke = useRef<{ points: number[]; screen: [number, number][] }>(undefined)
  const [at, setAt] = useState<[number, number]>()

  useEffect(() => {
    stroke.current = undefined
  }, [crop])

  const local = (event: PointerEvent): [number, number] => {
    const box = event.currentTarget.getBoundingClientRect()
    return [event.clientX - box.left, event.clientY - box.top]
  }

  const draw = () => {
    const target = canvas.current!
    target.width = target.clientWidth
    target.height = target.clientHeight
    const screen = stroke.current?.screen
    if (!screen) return
    const context = target.getContext('2d')!
    context.lineCap = context.lineJoin = 'round'
    context.lineWidth = brush.size
    context.strokeStyle = brush.erase ? 'rgb(239 68 68 / 0.55)' : 'rgb(34 197 94 / 0.55)'
    context.beginPath()
    context.moveTo(...screen[0]!)
    for (const point of screen) context.lineTo(...point)
    context.stroke()
  }

  const add = (event: PointerEvent) => {
    const [x, y] = local(event)
    const scale = crop.width / event.currentTarget.getBoundingClientRect().width
    stroke.current!.points.push(crop.x + x * scale, crop.y + y * scale)
    stroke.current!.screen.push([x, y])
    draw()
  }

  const finish = (event: PointerEvent) => {
    const done = stroke.current
    if (!done) return
    const scale = crop.width / event.currentTarget.getBoundingClientRect().width
    stroke.current = undefined
    draw()
    onStroke({ erase: brush.erase, ...onPhoto(image, turn, done.points, (brush.size / 2) * scale) })
  }

  return (
    <div className="absolute inset-0 overflow-hidden">
      <canvas
        ref={canvas}
        data-testid="brush"
        className="size-full cursor-crosshair touch-none"
        onPointerDown={(event) => {
          if (event.button !== 0) return
          event.currentTarget.setPointerCapture(event.pointerId)
          stroke.current = { points: [], screen: [] }
          add(event)
        }}
        onPointerMove={(event) => {
          setAt(local(event))
          if (stroke.current) add(event)
        }}
        onPointerUp={finish}
        onPointerCancel={() => {
          stroke.current = undefined
          draw()
        }}
        onPointerLeave={() => setAt(undefined)}
      />
      {at && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute rounded-full border border-white shadow-[0_0_0_1px_black]"
          style={{ left: at[0] - brush.size / 2, top: at[1] - brush.size / 2, width: brush.size, height: brush.size }}
        />
      )}
    </div>
  )
}
