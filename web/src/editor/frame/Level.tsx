/** A fine grid to line a horizon or the eyes up with, while the angle is dragged. */
export function Level() {
  return (
    <div
      aria-hidden="true"
      data-testid="level"
      // A light line beside a dark one, to show on any picture.
      className="pointer-events-none absolute inset-0 bg-[linear-gradient(to_right,rgb(255_255_255/0.45)_1px,rgb(0_0_0/0.35)_1px_2px,transparent_2px),linear-gradient(to_bottom,rgb(255_255_255/0.45)_1px,rgb(0_0_0/0.35)_1px_2px,transparent_2px)] bg-size-[32px_32px]"
    />
  )
}
