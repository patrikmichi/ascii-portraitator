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
