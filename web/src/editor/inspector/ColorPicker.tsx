import { PipetteIcon } from 'lucide-react'
import { useState, type KeyboardEvent, type PointerEvent } from 'react'
import { Input } from '@/components/ui/input'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { normalizeColor } from '../../engine'
import { IconButton } from '../IconButton'
import { hexOf, hsvOf, type Hsv } from './color'

declare global {
  interface Window {
    EyeDropper?: new () => { open(): Promise<{ sRGBHex: string }> }
  }
}

const arrows: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }

const clamp = (value: number) => Math.min(1, Math.max(0, value))

/**
 * A surface with a thumb, dragged or moved by the arrow keys. `x` and `y` are its place from 0 to 1;
 * a surface without `y` moves sideways only.
 */
function Surface(props: {
  label: string
  text: string
  x: number
  y?: number
  thumb: string
  className: string
  background: string
  onMove(x: number, y: number): void
  onEnd(): void
}) {
  const { label, text, x, y, thumb, className, background, onMove, onEnd } = props
  const point = (event: PointerEvent) => {
    const at = event.currentTarget.getBoundingClientRect()
    onMove(clamp((event.clientX - at.left) / at.width), clamp((event.clientY - at.top) / at.height))
  }
  const key = (event: KeyboardEvent) => {
    const arrow = arrows[event.key]
    if (!arrow) return
    event.preventDefault()
    const step = event.shiftKey ? 0.1 : 0.01
    const up = y === undefined ? -arrow[1] : 0
    onMove(clamp(x + (arrow[0] + up) * step), clamp((y ?? 0) + arrow[1] * step))
  }
  return (
    <div
      role="slider"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(x * 100)}
      aria-valuetext={text}
      tabIndex={0}
      onKeyDown={key}
      onKeyUp={(event) => arrows[event.key] && onEnd()}
      onPointerDown={(event) => {
        event.currentTarget.setPointerCapture(event.pointerId)
        point(event)
      }}
      onPointerMove={(event) => event.currentTarget.hasPointerCapture(event.pointerId) && point(event)}
      onPointerUp={onEnd}
      onPointerCancel={onEnd}
      className={`relative touch-none rounded-md outline-offset-2 ${className}`}
      style={{ background }}
    >
      <span
        aria-hidden="true"
        className="pointer-events-none absolute size-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow-[0_0_0_1px_rgb(0_0_0/0.45)]"
        style={{ left: `${x * 100}%`, top: y === undefined ? '50%' : `${y * 100}%`, background: thumb }}
      />
    </div>
  )
}

const hues = 'linear-gradient(to right, #f00, #ff0, #0f0, #0ff, #00f, #f0f, #f00)'

interface Props {
  /** The color's name in the settings. */
  label: string
  /** `#RRGGBB`. */
  value: string
  /** The look's colors, offered first. */
  look: readonly string[]
  recent: readonly string[]
  /** `transient` changes follow a drag, which `onCommit` ends. */
  onChange(color: string, transient?: boolean): void
  onCommit(): void
}

export function ColorPicker({ label, value, look, recent, onChange, onCommit }: Props) {
  // The hue and saturation are kept, since a grey or black color alone does not tell them.
  const [picked, setPicked] = useState<Hsv>(() => hsvOf(value))
  const hsv = hexOf(picked) === value.toUpperCase() ? picked : hsvOf(value)
  const [draft, setDraft] = useState<string>()
  const [error, setError] = useState<string>()

  const move = (next: Hsv) => {
    setPicked(next)
    onChange(hexOf(next), true)
  }
  const take = (color: string) => color !== value && onChange(color)
  const enter = () => {
    if (draft === undefined) return
    const color = normalizeColor(draft)
    if (!color) return setError('Enter a color such as #2C0842')
    setDraft(undefined)
    setError(undefined)
    take(color)
  }
  const pick = () =>
    new window.EyeDropper!().open().then(
      ({ sRGBHex }) => take(normalizeColor(sRGBHex) ?? value),
      // Escape ends the eyedropper without a color.
      () => {},
    )
  const offered = [
    { title: 'Look colors', colors: [...new Set(look)] },
    { title: 'Last used', colors: recent },
  ].filter(({ colors }) => colors.length)

  return (
    <div className="flex flex-col gap-3">
      <Surface
        label="Saturation and brightness"
        text={`Saturation ${Math.round(hsv.s * 100)}%, brightness ${Math.round(hsv.v * 100)}%`}
        x={hsv.s}
        y={1 - hsv.v}
        thumb={value}
        className="h-36"
        background={`linear-gradient(to top, #000, transparent), linear-gradient(to right, #fff, ${hexOf({ h: hsv.h, s: 1, v: 1 })})`}
        onMove={(s, y) => move({ h: hsv.h, s, v: 1 - y })}
        onEnd={onCommit}
      />
      <Surface
        label="Hue"
        text={`${Math.round(hsv.h)} degrees`}
        x={hsv.h / 360}
        thumb={hexOf({ h: hsv.h, s: 1, v: 1 })}
        className="mx-1.5 h-2.5"
        background={hues}
        onMove={(x) => move({ ...hsv, h: x * 360 })}
        onEnd={onCommit}
      />
      <div className="flex items-center gap-1.5">
        <Input
          aria-label={`${label} hex value`}
          aria-invalid={error !== undefined}
          spellCheck={false}
          className="min-w-0 flex-1 font-mono text-xs uppercase"
          value={draft ?? value}
          onChange={(event) => setDraft(event.target.value)}
          onBlur={enter}
          onKeyDown={(event) => event.key === 'Enter' && enter()}
        />
        {window.EyeDropper && (
          <IconButton label="Pick a color from the screen" onClick={() => void pick()}>
            <PipetteIcon />
          </IconButton>
        )}
      </div>
      {error && (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      )}
      {offered.map(({ title, colors }) => (
        <div key={title} role="group" aria-label={title} className="flex flex-col gap-1.5">
          <span aria-hidden="true" className="text-[0.6875rem] text-muted-foreground">
            {title}
          </span>
          <div className="flex flex-wrap gap-1.5">
            {colors.map((color) => (
              <Tooltip key={color}>
                <TooltipTrigger
                  render={
                    <button
                      type="button"
                      aria-label={color}
                      aria-pressed={color === value}
                      className="size-5 rounded-full border border-foreground/20 aria-pressed:ring-2 aria-pressed:ring-foreground aria-pressed:ring-offset-2 aria-pressed:ring-offset-popover pointer-coarse:size-8"
                      style={{ background: color }}
                      onClick={() => take(color)}
                    />
                  }
                />
                <TooltipContent>{color}</TooltipContent>
              </Tooltip>
            ))}
          </div>
        </div>
      ))}
    </div>
  )
}
