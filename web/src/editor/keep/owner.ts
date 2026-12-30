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
    let granted = false
    navigator.locks
      .request(lock, take ? { steal: true } : { ifAvailable: true }, (held) => {
        granted = held !== null
        resolve(granted)
        if (held) return new Promise<never>(() => {})
      })
      // It is refused where storage is, and then there is no telling either. A tab that asked to
      // take over is not the one for that.
      .catch(() => (granted ? lost() : resolve(!take)))
  })
}
