/** One opening of a photo. Its pixels do not tell it: a sample opens again with the ones it had. */
export type Opening = symbol

/** What was asked about a photo, while that opening of it lasts. */
export const forPhoto = <T extends { opening: Opening }>(asked: T | undefined, opening: Opening | undefined): T | undefined =>
  asked?.opening === opening ? asked : undefined

/** Lets only the newest of the answers under way land, and only while the opening it was asked in lasts. */
export function createClaims(open: () => Opening | undefined) {
  let turn = 0
  return {
    /** Asks whether what is about to be started may still land. */
    claim(): () => boolean {
      const [mine, opening] = [++turn, open()]
      return () => mine === turn && open() === opening
    },
    /** Something else was chosen, which nothing under way may replace. */
    drop() {
      turn++
    },
  }
}

/**
 * The choice of model that stands in an opening. One of fal.ai is good for the opening it was made
 * in: opening the photo again must not send it again.
 */
export function keptChoice<T extends { opening: Opening; remote?: unknown }>(choice: T | undefined, opening: Opening | undefined): T | undefined {
  return choice?.remote && choice.opening !== opening ? undefined : choice
}

/** Whether the photo has got another mask than the one it had, which is what was brushed on. */
export function replaces(had: { image: ImageData; mask: unknown } | undefined, now: { image: ImageData; mask: unknown }): boolean {
  return had?.image === now.image && had.mask !== now.mask
}
