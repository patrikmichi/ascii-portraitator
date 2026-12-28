/** A row that scrolls sideways: where it fades, and how far to scroll to show one of its parts. */

/** The room an edge fades over, which a revealed part is kept clear of. */
export const fadeWidth = 24

/** A mask that fades the edges beyond which there is more. */
export function fade({ scrollLeft, clientWidth, scrollWidth }: { scrollLeft: number; clientWidth: number; scrollWidth: number }) {
  const before = scrollLeft > 1
  const after = scrollLeft + clientWidth < scrollWidth - 1
  if (!before && !after) return
  const start = before ? `transparent, black ${fadeWidth}px` : 'black'
  const end = after ? `black calc(100% - ${fadeWidth}px), transparent` : 'black'
  return `linear-gradient(to right, ${start}, ${end})`
}

/** Where to scroll so that the part from `left` to `left + width` is clear of both fades. */
export function revealed(left: number, width: number, scrollLeft: number, clientWidth: number): number {
  return Math.max(Math.min(scrollLeft, left - fadeWidth), left + width + fadeWidth - clientWidth)
}
