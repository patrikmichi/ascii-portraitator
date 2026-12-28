/**
 * What tooltips hold to while things scroll: the open ones close, and content that moved under a
 * pointer that did not asks for none.
 */
export function createTooltipGuard() {
  const open = new Set<() => void>()
  let still = false
  let at = ''
  return {
    opened: (close: () => void) => void open.add(close),
    closed: (close: () => void) => void open.delete(close),
    scrolled() {
      still = true
      open.forEach((close) => close())
      open.clear()
    },
    moved(x: number, y: number) {
      if (at !== `${x},${y}`) still = false
      at = `${x},${y}`
    },
    allows: (reason: string) => !(still && reason === 'trigger-hover'),
  }
}

/** Whether a name printed on the page is missing part of itself: shortened, or past its last line. */
export const isCut = (shown: string, full: string, element: { scrollHeight: number; clientHeight: number }): boolean =>
  shown !== full || element.scrollHeight > element.clientHeight
