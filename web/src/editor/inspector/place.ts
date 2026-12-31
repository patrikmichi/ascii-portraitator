import type { Place } from '../../engine'

/** Kept within the picture, to a thousandth of it. */
export const share = (value: number) => Math.round(Math.min(1, Math.max(0, value)) * 1000) / 1000

/** A place as it is told to a screen reader. */
export const placeText = ([x, y]: Place) => `${Math.round(x * 100)}% across, ${Math.round(y * 100)}% down`

/** Where an arrow key takes a place, further with Shift. */
export function stepped([x, y]: Place, { key, shiftKey }: { key: string; shiftKey: boolean }): Place | undefined {
  const step = shiftKey ? 0.1 : 0.01
  const [dx, dy] = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[key] ?? []
  return dx === undefined ? undefined : [share(x + dx * step), share(y + dy! * step)]
}
