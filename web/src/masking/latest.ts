/**
 * Runs one job at a time in the sense that matters: starting a job aborts the one before,
 * and the earlier one rejects even if it had already produced a result.
 */
export function latest<T>() {
  let current: AbortController | undefined
  return async (job: (signal: AbortSignal) => Promise<T>): Promise<T> => {
    current?.abort()
    current = new AbortController()
    const { signal } = current
    const result = await job(signal)
    signal.throwIfAborted()
    return result
  }
}
