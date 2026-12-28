import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { duration, easing, fading } from '../slide'

/** What comes after an element in the panel it scrolls in, all of which moves when it opens or closes. */
function following(element: Element): Element[] {
  const found: Element[] = []
  for (let at = element; at.parentElement && !/auto|scroll/.test(getComputedStyle(at).overflowY); at = at.parentElement) {
    for (let next = at.nextElementSibling; next; next = next.nextElementSibling) found.push(next)
  }
  return found
}

/**
 * Settings that are there while there is a `value` of theirs. The page takes its new layout at once,
 * and the change is shown as the looks panel shows its own: what follows moves to its new place and
 * the settings fade, by transform and opacity only.
 */
export function Reveal<T>({ value, children }: { value: T | undefined; children(value: T): ReactNode }) {
  const [held, setHeld] = useState(value)
  if (value !== undefined && value !== held) setHeld(() => value)
  const open = value !== undefined
  const shown = open ? value : held
  const node = useRef<HTMLDivElement>(null)
  const was = useRef(open)

  useLayoutEffect(() => {
    if (was.current === open) return
    was.current = open
    const element = node.current
    if (!element || matchMedia('(prefers-reduced-motion: reduce)').matches) {
      if (!open) setHeld(undefined)
      return
    }
    const content = element.firstElementChild as HTMLElement
    const gap = parseFloat(getComputedStyle(element.parentElement!).rowGap) || 0
    // Closing, the settings take no room, the gap before them included, and stay where they were.
    element.style.marginTop = open ? '' : `${-gap}px`
    content.style.top = open ? '' : `${gap}px`
    const by = content.offsetHeight + gap
    const moves = following(element).map((each) =>
      // Added up, so that settings that open or close together move what follows by all of them.
      each.animate([{ transform: `translateY(${open ? -by : by}px)` }, { transform: 'translateY(0)' }], { duration, easing, composite: 'add' }),
    )
    const fade = content.animate(fading(open ? 0 : 1, open ? 1 : 0, 0.4), { duration, fill: open ? 'none' : 'forwards' })
    if (!open) fade.finished.then(() => setHeld(undefined), () => {})
    return () => {
      for (const animation of [...moves, fade]) animation.cancel()
    }
  }, [open])

  if (shown === undefined) return null
  return (
    <div ref={node} className={open ? undefined : 'relative h-0'} inert={!open}>
      {/* Drawn anew to go, which closes at once a picker or a list left open and still taking keys. */}
      <div key={open ? 'open' : 'closing'} className={open ? 'flow-root' : 'absolute inset-x-0 flow-root'}>
        {children(shown)}
      </div>
    </div>
  )
}
