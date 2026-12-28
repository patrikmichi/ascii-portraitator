import { PlusIcon } from 'lucide-react'
import { memo, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { flushSync } from 'react-dom'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { curveFunction, curvePoints, sameValue, type Curve, type Param, type ParamValue, type Recipe } from '../../engine'
import { curvesPresets } from '../../effects'
import { ChipRow } from '../ChipRow'
import { addPoint, movePoint, removable, removePoint, roomiestInput } from './curvePoints'
import { useHistogram } from './histogram'
import { SelectSetting } from './SelectSetting'
import { useDragged } from './useDragged'

/** What each channel is drawn in. */
const strokes: Record<string, string> = { rgb: 'stroke-foreground', red: 'stroke-red-500', green: 'stroke-green-500', blue: 'stroke-blue-500' }
const names: Record<string, string> = { rgb: 'RGB', red: 'Red', green: 'Green', blue: 'Blue' }
/** How near to a point a press takes it, and how far out of the graph a drag takes it off, in pixels. */
const reach = { mouse: 12, touch: 24, out: 32 }

const path = (points: Curve) => {
  const curve = curveFunction(points)
  const inputs = [...new Set([...Array.from({ length: 65 }, (_, i) => (i * 255) / 64), ...points.map(([x]) => x)])].sort((a, b) => a - b)
  return inputs.map((x, i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${(255 - curve(x)).toFixed(1)}`).join('')
}

/** The area under the counts, its height that of the tone most pixels have, the odd spike cut off. */
function Histogram({ recipe, effect }: { recipe: Recipe; effect: string }) {
  const counts = useHistogram(recipe, effect)
  if (!counts) return null
  const top = [...counts].sort((a, b) => a - b)[250]! || 1
  const heights = [...counts].map((count) => (255 - Math.min(1, count / top) * 204).toFixed(1))
  return <path data-testid="histogram" className="fill-foreground/15" d={`M0 255${heights.map((height, x) => `L${x} ${height}`).join('')}L255 255Z`} />
}

/** A tone typed in, taken when it is entered or the field is left. */
function ToneInput({ label, value, disabled, onEnter }: { label: string; value: number | undefined; disabled: boolean; onEnter(value: number): void }) {
  const [text, setText] = useState<string>()
  const take = () => {
    if (text?.trim() && Number.isFinite(Number(text))) onEnter(Number(text))
    setText(undefined)
  }
  return (
    <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
      {label}
      <Input
        aria-label={`${label} value`}
        inputMode="numeric"
        className="h-7 w-12 px-1.5 text-right text-xs tabular-nums pointer-coarse:h-9"
        disabled={disabled || value === undefined}
        value={text ?? (value === undefined ? '' : String(Math.round(value)))}
        onChange={(event) => setText(event.target.value)}
        onBlur={take}
        onKeyDown={(event) => event.key === 'Enter' && take()}
      />
    </label>
  )
}

interface Props {
  /** The curve settings of an effect, one a channel. */
  params: readonly Param[]
  values: Readonly<Record<string, ParamValue>>
  disabled: boolean
  /** The recipe and the effect the histogram is of. */
  histogram?: { recipe: Recipe; effect: string } | undefined
  onChange(id: string, value: ParamValue, transient?: boolean): void
  onCommit(): void
}

/** Curves of tones, set by their points on a graph. */
export const CurveSetting = memo(function CurveSetting({ params, values, disabled, histogram, onChange, onCommit }: Props) {
  const [tab, setTab] = useState(params[0]!.id)
  const [chosen, setChosen] = useState<number>()
  const graph = useRef<HTMLDivElement>(null)
  /** The drag under way: the curve as it was taken hold of, and the point held. */
  const [held, setHeld] = useState<{ from: Curve; at: number }>()
  const param = params.find(({ id }) => id === tab) ?? params[0]!
  const id = param.id
  const stored = values[id] as Curve
  const dragged = useDragged(stored, (next: Curve) => onChange(id, next, true), onCommit)
  const points = dragged.value
  const at = chosen !== undefined && chosen < points.length ? chosen : undefined
  const name = names[id] ?? param.label
  const preset = curvesPresets.find((each) => params.every((one) => sameValue(values[one.id], each.params[one.id])))?.id ?? ''

  const change = (next: Curve) => next !== points && onChange(id, next)
  const show = (next: string) => {
    setTab(next)
    setChosen(undefined)
  }

  const where = (event: PointerEvent<HTMLElement>) => {
    const box = event.currentTarget.getBoundingClientRect()
    return {
      box,
      x: ((event.clientX - box.left) / box.width) * 255,
      y: (1 - (event.clientY - box.top) / box.height) * 255,
      outside: Math.max(box.left - event.clientX, event.clientX - box.right, box.top - event.clientY, event.clientY - box.bottom),
    }
  }

  const press = (event: PointerEvent<HTMLElement>) => {
    if (disabled || event.button) return
    const { box, x, y } = where(event)
    const near = event.pointerType === 'mouse' ? reach.mouse : reach.touch
    const distances = points.map(([px, py]) => Math.hypot(((px - x) / 255) * box.width, ((py - y) / 255) * box.height))
    const nearest = distances.indexOf(Math.min(...distances))
    const taken = distances[nearest]! <= near ? { points, at: nearest } : addPoint(points, x, y)
    if (!taken) return
    event.preventDefault()
    const graph = event.currentTarget
    graph.setPointerCapture(event.pointerId)
    flushSync(() => {
      setHeld({ from: taken.points, at: taken.at })
      // Under way from the press on, so that undo ends it.
      dragged.change(taken.points)
    })
    // The point taken is there now, to be moved by keys or taken off.
    graph.querySelectorAll('button')[taken.at]!.focus({ preventScroll: true })
    setChosen(taken.at)
  }

  const move = (event: PointerEvent<HTMLElement>) => {
    if (!held) return
    if (!dragged.active) return setHeld(undefined)
    const { x, y, outside } = where(event)
    const off = outside > reach.out && removable(held.from, held.at)
    setChosen(off ? undefined : held.at)
    dragged.change(off ? removePoint(held.from, held.at) : movePoint(held.from, held.at, x, y))
  }

  const release = () => {
    if (!held) return
    setHeld(undefined)
    dragged.commit()
  }

  const key = (event: KeyboardEvent, index: number) => {
    // The pointer has the point.
    if (held) return
    const by = event.shiftKey ? 10 : 1
    const step = { ArrowLeft: [-by, 0], ArrowRight: [by, 0], ArrowUp: [0, by], ArrowDown: [0, -by] }[event.key]
    if (step) {
      const [x, y] = points[index]!
      change(movePoint(points, index, x + step[0]!, y + step[1]!))
    } else if (event.key === 'Delete' || event.key === 'Backspace') {
      change(removePoint(points, index))
      setChosen(undefined)
    } else return
    event.preventDefault()
    event.stopPropagation()
  }

  const add = () => {
    const input = roomiestInput(points)
    const added = addPoint(points, input, curveFunction(points)(input))
    if (!added || added.points === points) return
    // The new point is focused, to be moved by the arrow keys.
    flushSync(() => change(added.points))
    graph.current!.querySelectorAll('button')[added.at]!.focus()
  }

  const pick = (next: string) => {
    const tones = curvesPresets.find((each) => each.id === next)!.params
    for (const one of params) onChange(one.id, tones[one.id]!, true)
    setChosen(undefined)
    onCommit()
  }

  return (
    <div className="flex flex-col gap-3">
      {params.length > 1 && (
        <>
          <ChipRow chosen={preset} className="-mx-1">
            <ToggleGroup
              aria-label="Curve presets"
              spacing={0.5}
              className="w-max flex-nowrap px-1"
              disabled={disabled}
              value={[preset]}
              onValueChange={(next) => next[0] && pick(next[0] as string)}
            >
              {curvesPresets.map(({ id: each, label }) => (
                <ToggleGroupItem key={each} value={each} className="h-7 shrink-0 rounded-full px-2.5 text-xs font-normal text-muted-foreground aria-pressed:bg-foreground aria-pressed:text-background pointer-coarse:h-9">
                  {label}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
          </ChipRow>
          <SelectSetting label="Channel" value={id} options={params.map((one) => ({ value: one.id, label: names[one.id] ?? one.label }))} disabled={disabled} onChange={show} />
        </>
      )}
      <div
        ref={graph}
        data-testid="curve-graph"
        role="group"
        aria-label={`${name} curve`}
        className={`relative aspect-square w-full touch-none rounded-md border bg-muted/30 select-none ${disabled ? 'opacity-50' : 'cursor-crosshair'}`}
        onPointerDown={press}
        onPointerMove={move}
        onPointerUp={release}
        onPointerCancel={release}
        onLostPointerCapture={release}
      >
        <svg aria-hidden="true" viewBox="0 0 255 255" preserveAspectRatio="none" className="absolute inset-0 size-full fill-none [&_path]:[vector-effect:non-scaling-stroke]">
          {histogram && <Histogram {...histogram} />}
          <path className="stroke-border" d="M63.75 0V255M127.5 0V255M191.25 0V255M0 63.75H255M0 127.5H255M0 191.25H255" />
          {params
            .filter((one) => one.id !== id && !sameValue(values[one.id], one.default))
            .map((one) => (
              <path key={one.id} className={`${strokes[one.id]} opacity-30`} d={path(values[one.id] as Curve)} />
            ))}
          <path className={`${strokes[id] ?? 'stroke-foreground'} stroke-[1.5]`} d={path(points)} />
        </svg>
        {points.map(([x, y], index) => (
          <button
            key={index}
            type="button"
            disabled={disabled}
            aria-label={`Point ${index + 1}, input ${Math.round(x)}, output ${Math.round(y)}`}
            aria-pressed={index === at}
            className="absolute size-3 -translate-x-1/2 translate-y-1/2 rounded-full border-2 border-foreground bg-background outline-none focus-visible:ring-3 focus-visible:ring-ring/50 aria-pressed:bg-foreground"
            style={{ left: `${(x / 255) * 100}%`, bottom: `${(y / 255) * 100}%` }}
            onFocus={() => setChosen(index)}
            onKeyDown={(event) => key(event, index)}
          />
        ))}
      </div>
      <div className="flex items-center justify-between gap-2">
        <ToneInput label="Input" disabled={disabled} value={at === undefined ? undefined : points[at]![0]} onEnter={(x) => change(movePoint(points, at!, x, points[at!]![1]))} />
        <ToneInput label="Output" disabled={disabled} value={at === undefined ? undefined : points[at]![1]} onEnter={(y) => change(movePoint(points, at!, points[at!]![0], y))} />
      </div>
      <div className="flex justify-between gap-2">
        <Button
          variant="outline"
          className="h-7 px-2 text-xs pointer-coarse:h-9"
          aria-label={`Add point to ${name} curve`}
          disabled={disabled || points.length >= curvePoints.max}
          onClick={add}
        >
          <PlusIcon />
          Add point
        </Button>
        <Button
          variant="ghost"
          className="h-7 px-1.5 text-xs text-muted-foreground"
          aria-label={`Reset ${name} curve`}
          disabled={disabled || sameValue(points, param.default)}
          onClick={() => {
            setChosen(undefined)
            change(param.default as Curve)
          }}
        >
          Reset
        </Button>
      </div>
    </div>
  )
})
