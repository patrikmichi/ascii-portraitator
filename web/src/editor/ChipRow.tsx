import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { fade, revealed } from './chipScroll'

/**
 * One line of chips that scrolls sideways, by touch, wheel and keyboard, without a scroll bar. The
 * chosen chip, named by `chosen`, and a focused one are brought into sight.
 */
export function ChipRow({ chosen, className = '', children }: { chosen: string; className?: string; children: ReactNode }) {
  const row = useRef<HTMLDivElement>(null)
  const [mask, setMask] = useState<string>()
  const measure = useCallback(() => setMask(fade(row.current!)), [])

  const reveal = (chip: HTMLElement) => {
    const at = row.current!
    at.scrollLeft = revealed(chip.offsetLeft, chip.offsetWidth, at.scrollLeft, at.clientWidth)
    measure()
  }

  useEffect(() => {
    const target = row.current!
    const observer = new ResizeObserver(measure)
    observer.observe(target)
    // A wheel that turns up and down scrolls the line; React cannot keep it from the page.
    const wheel = (event: WheelEvent) => {
      if (Math.abs(event.deltaX) >= Math.abs(event.deltaY) || target.scrollWidth <= target.clientWidth) return
      event.preventDefault()
      target.scrollLeft += event.deltaY
    }
    target.addEventListener('wheel', wheel, { passive: false })
    return () => {
      observer.disconnect()
      target.removeEventListener('wheel', wheel)
    }
  }, [measure])

  useEffect(() => {
    const chip = row.current!.querySelector<HTMLElement>('[aria-pressed="true"]')
    if (chip) reveal(chip)
  }, [chosen])

  return (
    <div
      ref={row}
      onScroll={measure}
      onFocus={(event) => reveal(event.target)}
      style={{ maskImage: mask }}
      className={`relative min-w-0 overflow-x-auto overscroll-x-contain [scrollbar-width:none] ${className}`}
    >
      {children}
    </div>
  )
}
