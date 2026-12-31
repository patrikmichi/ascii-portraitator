/**
 * Runs work at most once a frame, the newest asked for, after that frame is on screen: what it
 * costs never holds back what shows it. `flush` runs what waits, at once.
 */
export function perFrame() {
  let waiting: (() => void) | undefined
  let frame: number | undefined
  let timer: ReturnType<typeof setTimeout> | undefined
  const flush = () => {
    if (frame !== undefined) cancelAnimationFrame(frame)
    clearTimeout(timer)
    frame = undefined
    const last = waiting
    waiting = undefined
    last?.()
  }
  return {
    push(run: () => void) {
      waiting = run
      frame ??= requestAnimationFrame(() => (timer = setTimeout(flush)))
    },
    flush,
    /** Forgets what waits. */
    drop() {
      waiting = undefined
      flush()
    },
  }
}
