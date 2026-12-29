import { useState, type CSSProperties, type PointerEvent } from 'react'

/** Rows of a stack, listed from the top down, dragged to another place by their handles. */
export function useReorder(count: number, disabled: boolean, move: (from: number, to: number) => void) {
  /** A row on its way: how far it has come, in pixels, and the places it passes. */
  const [drag, setDrag] = useState<{ from: number; start: number; step: number; by: number }>()
  /** The place a dragged row would take, counted from the bottom. */
  const target = drag ? Math.max(0, Math.min(count - 1, drag.from - Math.round(drag.by / drag.step))) : undefined
  const offset = (index: number): number => {
    if (!drag || target === undefined) return 0
    if (index === drag.from) return drag.by
    if (index > drag.from && index <= target) return drag.step
    return index < drag.from && index >= target ? -drag.step : 0
  }
  return {
    /** Whether this row is the one on its way. */
    lifted: (index: number) => drag?.from === index,
    row(index: number): { style: CSSProperties; className: string } {
      return {
        style: { transform: offset(index) ? `translateY(${offset(index)}px)` : undefined },
        className: `relative py-0.5 ${drag ? (drag.from === index ? 'z-10' : 'transition-transform duration-150 motion-reduce:transition-none') : ''}`,
      }
    },
    handle: (index: number) => ({
      onPointerDown(event: PointerEvent<HTMLElement>) {
        if (disabled || count < 2 || event.button) return
        event.currentTarget.setPointerCapture(event.pointerId)
        const step = event.currentTarget.closest('li')!.offsetHeight
        setDrag({ from: index, start: event.clientY, step, by: 0 })
      },
      onPointerMove(event: PointerEvent) {
        if (drag) setDrag({ ...drag, by: event.clientY - drag.start })
      },
      onPointerUp() {
        if (drag) move(drag.from, target!)
        setDrag(undefined)
      },
      onPointerCancel: () => setDrag(undefined),
    }),
  }
}
