import { ChevronsLeftRightIcon } from 'lucide-react'
import type { PointerEvent } from 'react'

interface Props {
  /** The part of the picture on the stage, in the stage's pixels. */
  area: { left: number; top: number; width: number; height: number }
  /** Where the divider stands, as a share of that part's width. */
  split: number
  onSplit(split: number): void
}

const tag = 'pointer-events-none absolute top-3 rounded-md bg-black/70 px-2 py-1 text-xs text-white'

const held = (split: number) => Math.min(1, Math.max(0, split))

/** The line between the photo and the artwork, dragged by its handle. */
export function CompareDivider({ area, split, onSplit }: Props) {
  const drag = (event: PointerEvent) => {
    if (!event.currentTarget.hasPointerCapture(event.pointerId)) return
    const bounds = event.currentTarget.parentElement!.getBoundingClientRect()
    onSplit(held((event.clientX - bounds.left) / bounds.width))
  }
  return (
    <div data-slide="center" className="pointer-events-none absolute" style={area}>
      <span className={`${tag} left-3`}>Before</span>
      <span className={`${tag} right-3`}>After</span>
      <div
        role="slider"
        aria-label="Compare divider"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(split * 100)}
        aria-valuetext={`${Math.round(split * 100)}% photo`}
        tabIndex={0}
        onPointerDown={(event) => {
          event.stopPropagation()
          event.currentTarget.setPointerCapture(event.pointerId)
        }}
        onPointerMove={drag}
        onKeyDown={(event) => {
          const step = { ArrowLeft: -1, ArrowRight: 1 }[event.key]
          if (!step) return
          event.preventDefault()
          event.stopPropagation()
          onSplit(held(split + step * (event.shiftKey ? 0.1 : 0.02)))
        }}
        className="group/divider pointer-events-auto absolute inset-y-0 w-8 -translate-x-1/2 cursor-ew-resize touch-none focus-visible:outline-none!"
        style={{ left: `${split * 100}%` }}
      >
        <span className="absolute inset-y-0 left-1/2 w-0.5 -translate-x-1/2 bg-white shadow-[0_0_0_1px_rgb(0_0_0/0.35)]" />
        <span className="absolute top-1/2 left-1/2 flex size-8 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-white text-black shadow-md ring-ring group-focus-visible/divider:ring-3">
          <ChevronsLeftRightIcon className="size-4" />
        </span>
      </div>
    </div>
  )
}
