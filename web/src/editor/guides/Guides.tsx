import { Fragment, useRef, type KeyboardEvent, type PointerEvent, type ReactNode, type RefObject } from 'react'
import { allParams, type Params, type ParamValue, type Place, type PostEffect, type PostStep } from '../../engine'
import { registry } from '../../effects'
import { placeText, share, stepped } from '../inspector/place'
import { useDragged } from '../inspector/useDragged'
import { guidesOf } from './guidesOf'

/** How far inside the picture a grip stays, and how far from the effect's place a ring's does. */
const inset = 10
const stem = 32
/** How long the line of an angle is, in screen pixels. */
const spoke = 64

export interface GuideActions {
  /** Changes settings of an effect. A transient change becomes one undo step at the next `onCommit`. */
  onGuide(id: string, part: Params, transient?: boolean): void
  onCommit(): void
  onCancel(): void
}

interface Props extends GuideActions {
  step: PostStep
  /** The picture as it is on screen, in screen pixels. */
  size: { width: number; height: number }
}

/** A pointer where a drag began or is now, as shares of the picture. */
type At = Place

/** A press that moves less than this, in screen pixels, is no drag. */
const slack = 3

/** The pointer that has a handle, one at a time, and what its moves change. */
interface Hold {
  pointer: number
  down: { x: number; y: number }
  dragging?: boolean
  area: DOMRect
  move(to: At): Params
}

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value))
const thousandth = (value: number) => Math.round(value * 1000) / 1000

interface HandleProps {
  label: string
  value: number
  text: string
  min: number
  max: number
  left: number
  top: number
  cursor: string
  /** A grip that sizes or turns, told apart from the dot of the place. */
  grip?: boolean
  /** Gives the drag that starts at a pointer: what it changes as the pointer moves. */
  grab(from: At): (to: At) => Params
  press(event: KeyboardEvent): Params | undefined
  change(part: Params): void
  commit(): void
  cancel(): void
  active: boolean
  holdRef: RefObject<Hold | undefined>
}

/** A grip on the picture, dragged by pointer or finger and moved by the arrow keys. */
function Handle({ label, value, text, min, max, left, top, cursor, grip, grab, press, change, commit, cancel, active, holdRef }: HandleProps) {
  const at = ({ clientX, clientY }: PointerEvent, area: DOMRect): At => [(clientX - area.left) / area.width, (clientY - area.top) / area.height]
  const end = ({ pointerId }: PointerEvent) => {
    if (holdRef.current?.pointer !== pointerId) return
    holdRef.current = undefined
    commit()
  }
  return (
    <span
      role="slider"
      tabIndex={0}
      aria-label={label}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={value}
      aria-valuetext={text}
      className={`pointer-events-auto absolute flex size-6 -translate-1/2 touch-none items-center justify-center rounded-full outline-offset-0 focus-visible:outline-2 focus-visible:outline-sky-400 pointer-coarse:size-11 ${cursor}`}
      style={{ left, top }}
      onPointerDown={(event) => {
        if (event.button !== 0) return
        // The stage would move the view.
        event.stopPropagation()
        event.preventDefault()
        if (holdRef.current) return
        event.currentTarget.focus()
        event.currentTarget.setPointerCapture(event.pointerId)
        const area = event.currentTarget.parentElement!.getBoundingClientRect()
        holdRef.current = { pointer: event.pointerId, down: { x: event.clientX, y: event.clientY }, area, move: grab(at(event, area)) }
      }}
      onPointerMove={(event) => {
        const held = holdRef.current
        if (held?.pointer !== event.pointerId) return
        event.stopPropagation()
        held.dragging = held.dragging || Math.hypot(event.clientX - held.down.x, event.clientY - held.down.y) >= slack
        if (held.dragging) change(held.move(at(event, held.area)))
      }}
      onPointerUp={end}
      onPointerCancel={end}
      onLostPointerCapture={end}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && (holdRef.current || active)) {
          event.preventDefault()
          event.stopPropagation()
          holdRef.current = undefined
          return cancel()
        }
        if (event.ctrlKey || event.metaKey || event.altKey) return
        const part = press(event)
        if (!part) return
        event.preventDefault()
        event.stopPropagation()
        change(part)
      }}
      // A run of arrow presses is one step, which ends when the key is let go.
      onKeyUp={(event) => event.key.startsWith('Arrow') && !holdRef.current && commit()}
      onBlur={() => active && !holdRef.current && commit()}
    >
      <span
        className={`rounded-full border-2 shadow-[0_0_0_1px_rgb(0_0_0/0.6)] ${grip ? 'size-3 border-black bg-white pointer-coarse:size-3.5' : 'size-3.5 border-white bg-black pointer-coarse:size-4'}`}
      />
    </span>
  )
}

/** What an arrow key adds: right and up are more. */
const more = ({ key, shiftKey }: KeyboardEvent, step: number): number | undefined => {
  const way = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1 }[key]
  return way && way * step * (shiftKey ? 10 : 1)
}

/** Lines over the picture, light with a dark edge so that they show on any of it. */
function Lines({ children }: { children: (props: { className: string; strokeWidth: number }) => ReactNode }) {
  return (
    <svg aria-hidden="true" className="absolute inset-0 size-full overflow-hidden" fill="none">
      {children({ className: 'stroke-black/60', strokeWidth: 3 })}
      {children({ className: 'stroke-white', strokeWidth: 1 })}
    </svg>
  )
}

/** The handles of one effect over the picture: a dot for its place, and a ring, a band or a line. */
export function Guides({ step, size, onGuide, onCommit, onCancel }: Props) {
  const holdRef = useRef<Hold>(undefined)
  const effect = registry.post.find(({ id }) => id === step.id)!
  const dragged = useDragged<Params>({}, (part) => onGuide(effect.id, part, true), onCommit, onCancel)
  const given = allParams(effect.params, step.params)
  const values = { ...given, ...dragged.value }
  const change = (part: Params) => dragged.change({ ...dragged.value, ...part })
  const common = { change, commit: dragged.commit, cancel: dragged.cancel, active: dragged.active, holdRef }
  const { ring, band, angle } = guidesOf(effect.id)
  const { width, height } = size
  const point = effect.params.find((param) => param.type === 'point')
  const [x, y] = point ? (values[point.id] as Place) : [0.5, 0.5]
  const center = { left: x * width, top: y * height }
  const inside = (left: number, top: number) => ({
    left: clamp(left, inset, Math.max(inset, width - inset)),
    top: clamp(top, inset, Math.max(inset, height - inset)),
  })
  const range = (id: string) => effect.params.find((param) => param.id === id) as Extract<PostEffect['params'][number], { type: 'number' }>
  const label = (name: string) => `${effect.label} ${name.toLowerCase()}`
  const percent = (value: number) => `${Math.round(value * 100)}%`

  const ringGrip = () => {
    const { param, unit } = ring!
    const { min, max, label: name, maxText } = range(param)
    const value = values[param] as number
    const [rx, ry] = unit(values, size)
    // Toward the side with more room, and clear of the dot however small the ring.
    const way = x > 0.5 ? -1 : 1
    const place = inside(center.left + way * Math.max(stem, value * rx), center.top)
    const reach = Math.abs(place.left - center.left)
    const set = (next: number) => ({ [param]: thousandth(clamp(next, min, max)) })
    return {
      rx: value * rx,
      ry: value * ry,
      at: place,
      handle: (
        <Handle
          {...common}
          grip
          {...place}
          label={label(name)}
          value={Math.round(value * 100)}
          text={(value === max && maxText) || percent(value)}
          min={Math.round(min * 100)}
          max={Math.round(max * 100)}
          cursor="cursor-ew-resize"
          grab={(from) => {
            // A ring that reaches past its grip comes to the grip, and goes on from there.
            const start = Math.min(value, reach / rx)
            const away = ([across]: At) => Math.abs((across - x) * width)
            return (to) => set(start + (away(to) - away(from)) / rx)
          }}
          press={(event) => {
            const by = more(event, 0.01)
            return by === undefined ? undefined : set(value + by)
          }}
        />
      ),
    }
  }

  /** A level line of the band at a height, with its grip a way along it. */
  const level = (name: string, at: number, along: number, grab: HandleProps['grab'], value: number, press: HandleProps['press'], text: string, max: number) => (
    <Handle
      {...common}
      grip={along !== 0.5}
      {...inside(along * width, at * height)}
      label={label(name)}
      value={Math.round(value * 100)}
      text={text}
      min={0}
      max={Math.round(max * 100)}
      cursor="cursor-ns-resize"
      grab={grab}
      press={press}
    />
  )

  const bandGrips = () => {
    const middle = range(band!.middle)
    const half = range(band!.half)
    const at = values[middle.id] as number
    const reach = values[half.id] as number
    const setAt = (next: number) => ({ [middle.id]: thousandth(clamp(next, middle.min, middle.max)) })
    const setReach = (next: number) => ({ [half.id]: thousandth(clamp(next, half.min, half.max)) })
    // Down moves a line down the picture.
    const down = (event: KeyboardEvent) => {
      const by = more(event, 0.01)
      return by === undefined ? undefined : event.key === 'ArrowUp' || event.key === 'ArrowDown' ? -by : by
    }
    const moveMiddle = (event: KeyboardEvent) => {
      const by = down(event)
      return by === undefined ? undefined : setAt(at + by)
    }
    // Up and down move the edge, which widens or narrows the band by the side it is on.
    const widen = (side: number) => (event: KeyboardEvent) => {
      const by = more(event, 0.01)
      const vertical = event.key === 'ArrowUp' || event.key === 'ArrowDown'
      return by === undefined ? undefined : setReach(reach + (vertical ? -side * by : by))
    }
    return {
      lines: [at - reach, at, at + reach],
      handles: (
        <>
          {level(middle.label, at, 0.5, ([, from]) => ([, to]) => setAt(at + to - from), at, moveMiddle, `${percent(at)} down`, middle.max)}
          {[-1, 1].map((side) => (
            <Fragment key={side}>
              {level(
                `${half.label} ${side < 0 ? 'top' : 'bottom'} edge`,
                at + side * reach,
                side < 0 ? 0.2 : 0.8,
                ([, from]) => ([, to]) => setReach(reach + side * (to - from)),
                reach,
                widen(side),
                percent(reach),
                half.max,
              )}
            </Fragment>
          ))}
        </>
      ),
    }
  }

  const angleGrip = () => {
    const id = angle!
    const { min, max, label: name } = range(id)
    const value = values[id] as number
    const long = Math.min(spoke, width / 2, height / 2)
    const radians = (value * Math.PI) / 180
    const end = { left: center.left + Math.cos(radians) * long, top: center.top + Math.sin(radians) * long }
    const set = (next: number) => ({ [id]: clamp(((Math.round(next) % 360) + 360) % 360, min, max) })
    const toward = ([across, down]: At) => (Math.atan2((down - y) * height, (across - x) * width) * 180) / Math.PI
    return {
      end,
      handle: (
        <Handle
          {...common}
          grip
          {...inside(end.left, end.top)}
          label={label(name)}
          value={Math.round(value)}
          text={`${Math.round(value)} degrees`}
          min={min}
          max={max}
          cursor="cursor-grab"
          grab={(from) => (to) => set(value + toward(to) - toward(from))}
          press={(event) => {
            const by = more(event, 1)
            return by === undefined ? undefined : set(value + by)
          }}
        />
      ),
    }
  }

  const around = ring && ringGrip()
  const sharp = band && bandGrips()
  const turned = angle ? angleGrip() : undefined
  return (
    <div data-testid="guides" className="pointer-events-none absolute inset-0">
      <Lines>
        {(line) => (
          <>
            {around && <ellipse {...line} data-ring cx={center.left} cy={center.top} rx={around.rx} ry={around.ry} />}
            {/* The radius, which says what the grip belongs to where the ring is past the picture. */}
            {around && <line {...line} x1={center.left} y1={center.top} x2={around.at.left} y2={around.at.top} strokeDasharray="6 4" />}
            {sharp?.lines.map((at, index) => (
              <line {...line} key={index} x1="0" x2={width} y1={at * height} y2={at * height} strokeDasharray={index === 1 ? undefined : '6 4'} />
            ))}
            {turned && <line {...line} x1={center.left} y1={center.top} x2={turned.end.left} y2={turned.end.top} />}
          </>
        )}
      </Lines>
      {sharp?.handles}
      {around?.handle}
      {turned?.handle}
      {point && (
        <Handle
          {...common}
          {...inside(center.left, center.top)}
          label={label(point.label)}
          value={Math.round(x * 100)}
          text={placeText([x, y])}
          min={0}
          max={100}
          cursor="cursor-move"
          grab={([fromX, fromY]) =>
            ([toX, toY]) => ({ [point.id]: [share(x + toX - fromX), share(y + toY - fromY)] as ParamValue })
          }
          press={(event) => {
            const next = stepped([x, y], event)
            return next && { [point.id]: next }
          }}
        />
      )}
    </div>
  )
}
