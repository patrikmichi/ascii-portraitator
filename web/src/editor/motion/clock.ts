/**
 * The time of what is playing, kept outside React so that a frame draws the picture and the time
 * track alone, and nothing of the editor is rendered again for it.
 */
export function createClock(now: () => number = () => performance.now()) {
  const listeners = new Set<() => void>()
  /** Seconds into the motion where it stands, or stood when it was last started. */
  let held: number | undefined
  /** When it was started, in ms; absent while it stands. */
  let since: number | undefined

  const time = () => (since === undefined ? held : held! + (now() - since) / 1000)
  const set = (at: number | undefined, running: boolean) => {
    held = at
    since = running ? now() : undefined
    for (const changed of listeners) changed()
  }
  const playing = () => since !== undefined
  const play = () => {
    if (!playing()) set(held ?? 0, true)
  }
  const pause = () => {
    if (playing()) set(time(), false)
  }

  return {
    subscribe(changed: () => void) {
      listeners.add(changed)
      return () => void listeners.delete(changed)
    },
    playing,
    /** The time as it is now; undefined while nothing has moved yet, which shows the still picture. */
    time,
    /** The time it stands at, which stays the same for as long as it plays. */
    held: () => held,
    play,
    pause,
    toggle: () => (playing() ? pause() : play()),
    /** From the start of the loop. */
    restart: () => set(0, true),
    seek: (seconds: number) => set(seconds, false),
    /** Back to the still picture. */
    stop() {
      if (held !== undefined || playing()) set(undefined, false)
    },
  }
}

export type Clock = ReturnType<typeof createClock>

export const reducedMotion = (): boolean => matchMedia('(prefers-reduced-motion: reduce)').matches
