import { useEffect, useState } from 'react'
import { perFrame } from '../../lib/perFrame'

/** The drags under way. */
const drags = new Set<() => void>()

/**
 * Passes on what is being dragged and lets go of it, which undo and redo do first: a value that
 * arrived after them would be put on top of what they brought back.
 */
export const settleDrags = () => drags.forEach((settle) => settle())

/**
 * A value as a control has it while it is dragged: shown at once, and passed on once a frame at
 * most. `commit` passes on what is left and ends the drag.
 */
export function useDragged<T>(value: T, onChange: (value: T) => void, onCommit: () => void) {
  const [held, setHeld] = useState<{ value: T }>()
  const [passed] = useState(perFrame)
  const [settle] = useState(() => () => {
    drags.delete(settle)
    passed.flush()
    setHeld(undefined)
  })
  // A control that goes in the middle of a drag still hands over where it was.
  useEffect(() => settle, [settle])

  return {
    value: held ? held.value : value,
    /** Whether a drag is under way, which undo and redo end. */
    active: held !== undefined,
    change(next: T) {
      setHeld({ value: next })
      drags.add(settle)
      passed.push(() => onChange(next))
    },
    commit() {
      settle()
      onCommit()
    },
  }
}
