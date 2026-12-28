import { useEffect, useRef, useState } from 'react'
import { perFrame } from '../../lib/perFrame'

/**
 * A value as a control has it while it is dragged: shown at once, and passed on once a frame at
 * most. `commit` passes on what is left and ends the drag.
 */
export function useDragged<T>(value: T, onChange: (value: T) => void, onCommit: () => void) {
  const [held, setHeld] = useState<{ value: T }>()
  const latest = useRef(onChange)
  useEffect(() => {
    latest.current = onChange
  })
  const [passed] = useState(() => perFrame<T>((next) => latest.current(next)))
  // A control that goes in the middle of a drag still hands over where it was.
  useEffect(() => passed.flush, [passed])

  return {
    value: held ? held.value : value,
    change(next: T) {
      setHeld({ value: next })
      passed.push(next)
    },
    commit() {
      passed.flush()
      setHeld(undefined)
      onCommit()
    },
  }
}
