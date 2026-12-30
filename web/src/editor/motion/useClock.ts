import { useSyncExternalStore } from 'react'
import type { Clock } from './clock'

export const usePlaying = (clock: Clock): boolean => useSyncExternalStore(clock.subscribe, clock.playing)

/** The time it stands at, which does not change while it plays. */
export const useHeldTime = (clock: Clock): number | undefined => useSyncExternalStore(clock.subscribe, clock.held)
