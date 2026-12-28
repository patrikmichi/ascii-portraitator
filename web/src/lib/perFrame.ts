/**
 * Passes values on at most once a frame, the newest, after that frame is on screen: what taking
 * one costs never holds back what shows it. `flush` passes on what waits, at once.
 */
export function perFrame<T>(pass: (value: T) => void) {
  let waiting: { value: T } | undefined
  let frame: number | undefined
  let timer: ReturnType<typeof setTimeout> | undefined
  const flush = () => {
    if (frame !== undefined) cancelAnimationFrame(frame)
    clearTimeout(timer)
    frame = undefined
    const last = waiting
    waiting = undefined
    if (last) pass(last.value)
  }
  return {
    push(value: T) {
      waiting = { value }
      frame ??= requestAnimationFrame(() => (timer = setTimeout(flush)))
    },
    flush,
  }
}
