import { useEffect, useState } from 'react'
import type { Turn } from '../../engine'
import { dragging, onDragsEnd } from '../inspector/useDragged'

/** How long a drag holds still before the angle it stopped at is drawn. */
const rest = 200

/**
 * The turn to draw. An angle that is being dragged is drawn once it rests, and until then the
 * picture on screen is only tilted. Everything else is drawn at once.
 */
export function useRestedTurn(turn: Turn | undefined): Turn | undefined {
  const [rested, setRested] = useState(turn)
  const same = (one: Turn = {}, other: Turn = {}) =>
    one.rotate === other.rotate && one.flipX === other.flipX && one.flipY === other.flipY
  const held = turn !== rested && same(turn, rested) && dragging()
  if (!held && turn !== rested) setRested(turn)
  useEffect(() => {
    if (!held) return
    const take = () => setRested(turn)
    const timer = setTimeout(take, rest)
    const off = onDragsEnd(take)
    return () => {
      clearTimeout(timer)
      off()
    }
  }, [held, turn])
  return held ? rested : turn
}
