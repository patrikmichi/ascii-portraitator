/**
 * A change of layout shown as one movement. The page takes its new layout at once, and each marked
 * element is animated from where it was, by transform and opacity only, which go on while the page
 * is busy.
 *
 * `data-slide="move"` is moved and scaled from its old rectangle, `"shift"` moves with its left
 * edge and `"center"` with its middle. A part marked `data-slide-by` gives the rectangle of a
 * "move". `data-fade` is the share of the time in which an element fades out, at the start, or in,
 * at the end. `data-stays` keeps an element in sight until the movement is over, `data-unclip`
 * lets what is moving be seen beyond it, and `data-relayout` is told to lay itself out anew.
 */
export const duration = 250
export const easing = 'cubic-bezier(0.3, 0, 0.1, 1)'

export interface Box {
  left: number
  top: number
  width: number
  height: number
}

export type Way = 'move' | 'shift' | 'center'

/** The transform that shows what is laid out at `to` where `from` was. It is applied about `origin`. */
export function between(way: Way, from: Box, to: Box, origin: Pick<Box, 'left' | 'top'>): string {
  if (way === 'shift') return `translate(${from.left - to.left}px, ${from.top - to.top}px)`
  if (way === 'center') {
    const dx = from.left + from.width / 2 - to.left - to.width / 2
    return `translate(${dx}px, ${from.top + from.height / 2 - to.top - to.height / 2}px)`
  }
  const [sx, sy] = [from.width / to.width, from.height / to.height]
  const x = from.left - origin.left - sx * (to.left - origin.left)
  const y = from.top - origin.top - sy * (to.top - origin.top)
  return `translate(${x}px, ${y}px) scale(${sx}, ${sy})`
}

/** The opacities on the way from one to another: out in the first `share` of the time, in during the last. */
export function fading(from: number, to: number, share: number): Keyframe[] {
  const out = to < from
  return [{ opacity: from }, { opacity: out ? to : from, offset: out ? share : 1 - share }, { opacity: to }]
}

let running: Animation[] = []
let over: Promise<void> | undefined
let tidy = () => {}

const marked = <T extends Element = HTMLElement>(name: string) => [...document.querySelectorAll<T & HTMLElement>(`[data-${name}]`)]

const boxOf = (element: HTMLElement) => (element.querySelector('[data-slide-by]') ?? element).getBoundingClientRect()

/** Makes the change and moves the page from how it looked to how it does, from midway if it is turned around. */
export function slide(change: () => void): void {
  // Read while the last movement still holds them where they are on screen.
  const places = new Map(marked('slide').map((element) => [element, boxOf(element)]))
  const opacities = new Map(marked('fade').map((element) => [element, Number(getComputedStyle(element).opacity)]))
  running.forEach((animation) => animation.cancel())
  running = []
  tidy()
  change()
  for (const element of marked('relayout')) element.dispatchEvent(new Event('relayout'))
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
    over = undefined
    return
  }

  const animate = (element: HTMLElement, frames: Keyframe[]) =>
    running.push(element.animate(frames, { duration, easing: 'transform' in frames[0]! ? easing : 'linear' }))
  // All are measured before the first is animated, so that the page is laid out once.
  const moves = marked('slide').flatMap((element) => {
    const [from, to] = [places.get(element), boxOf(element)]
    if (!from?.width || !to.width) return []
    const at = element.getBoundingClientRect()
    return [{ element, transform: between(element.dataset.slide as Way, from, to, at) }]
  })
  const fades = marked('fade').map((element) => ({ element, to: Number(getComputedStyle(element).opacity) }))
  const stays = marked('stays')
  const unclipped = marked('unclip')
  for (const element of stays) element.style.visibility = 'visible'
  for (const element of unclipped) element.style.overflow = 'visible clip'
  tidy = () => {
    for (const element of stays) element.style.visibility = ''
    for (const element of unclipped) element.style.overflow = ''
    tidy = () => {}
  }
  for (const { element, transform } of moves) {
    animate(element, [
      { transform, transformOrigin: '0 0' },
      { transform: 'none', transformOrigin: '0 0' },
    ])
  }
  for (const { element, to } of fades) {
    const from = opacities.get(element) ?? to
    if (from !== to) animate(element, fading(from, to, Number(element.dataset.fade)))
  }

  const current = Promise.all(running.map((animation) => animation.finished)).then(
    () => {
      if (over !== current) return
      over = undefined
      running = []
      tidy()
    },
    // Turned around: the movement that took over ends it.
    () => {},
  )
  over = current
}

/** Runs `work` now, or once nothing is sliding and the page has nothing else to do. Returns how to call it off. */
export function whenStill(work: () => void): () => void {
  let off = false
  let idle: number | undefined
  const wait = () => {
    if (off) return
    if (over) return void over.then(wait)
    idle = window.setTimeout(work)
  }
  if (over) wait()
  else work()
  return () => {
    off = true
    clearTimeout(idle)
  }
}
