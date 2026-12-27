/** What was asked about a photo, while that photo is still the open one. */
export const forPhoto = <T extends { image: ImageData }>(asked: T | undefined, image: ImageData | undefined): T | undefined =>
  asked?.image === image ? asked : undefined

/** Lets only the newest of the answers under way land, and only while its photo is the open one. */
export function createClaims(open: () => ImageData | undefined) {
  let turn = 0
  return {
    /** Asks whether what is about to be started may still land. */
    claim(): () => boolean {
      const [mine, image] = [++turn, open()]
      return () => mine === turn && open() === image
    },
    /** Something else was chosen, which nothing under way may replace. */
    drop() {
      turn++
    },
  }
}

/**
 * The choice of model that stands once `image` is the open photo. One of fal.ai is good for one
 * opening of its photo: a sample opens again as the same image, and must not be sent again by that.
 */
export function keptChoice<T extends { image: ImageData; remote?: unknown }>(choice: T | undefined, image: ImageData | undefined): T | undefined {
  return choice?.remote && choice.image !== image ? undefined : choice
}

/** Whether the photo has got another mask than the one it had, which is what was brushed on. */
export function replaces(had: { image: ImageData; mask: unknown } | undefined, now: { image: ImageData; mask: unknown }): boolean {
  return had?.image === now.image && had.mask !== now.mask
}
