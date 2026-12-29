/**
 * Scrolls the panel until the element is in sight. The panel alone: `scrollIntoView` would move the
 * page around it too, and on a phone the panel can reach below the window.
 */
export function showInPanel(element: Element) {
  const view = element.closest('[data-slot="scroll-area-viewport"]')
  if (!view) return
  const { top, bottom } = view.getBoundingClientRect()
  const at = element.getBoundingClientRect()
  const below = at.bottom - Math.min(bottom, innerHeight)
  // Where there is no room for all of it, its start stays in sight.
  if (below > 0) view.scrollTop += Math.min(below + 8, at.top - top)
}
