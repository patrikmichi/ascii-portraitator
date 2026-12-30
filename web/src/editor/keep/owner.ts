/** Which of the open tabs keeps its work, so that none overwrites another's. */
const lock = 'portraitator-work'

/**
 * Resolves to whether this tab is the one. With `take` it becomes it, and the one that was is
 * told by its `lost`. It stays so until it is closed.
 */
export function own(lost: () => void, take = false): Promise<boolean> {
  // Without locks there is no telling, and one tab is the common case.
  if (!navigator.locks) return Promise.resolve(true)
  return new Promise((resolve) => {
    navigator.locks
      .request(lock, take ? { steal: true } : { ifAvailable: true }, (held) => {
        resolve(held !== null)
        if (held) return new Promise<never>(() => {})
      })
      .catch(lost)
  })
}
