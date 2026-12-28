/** The shares of the full size a moving preview is drawn at, the largest first. */
const steps = [1, 0.75, 0.5, 0.375, 0.25]
/**
 * How long a frame may hold the graphics processor, in ms, well under the 50 a task of the page is
 * noted from: the page waits for the processor before it can show anything.
 */
const budget = 30
/** A larger step is taken only with room to spare, so that the size does not go back and forth. */
const spare = 25

/**
 * Chooses how small a preview is drawn while a setting is dragged, from how long frames took. A
 * computer that draws a full frame within the budget is always given the full size.
 */
export function createPreviewScale() {
  /** What a full frame would have taken, by each of the last two. */
  let full: number[] = []
  let at = 0
  return {
    get value() {
      return steps[at]!
    },
    /** Notes a frame drawn at a share of the full size. The time grows with the pixels. */
    note(ms: number, scale: number) {
      full = [...full.slice(-1), ms / scale ** 2]
      if (full.length < 2) return
      // Smaller only when both frames were slow, so that a single one, such as the first of an
      // effect, changes nothing; larger only when both were fast.
      const slow = Math.min(...full)
      const fitting = steps.findIndex((step) => slow * step ** 2 <= budget)
      const wanted = fitting < 0 ? steps.length - 1 : fitting
      if (wanted > at) at = wanted
      else if (at > 0 && Math.max(...full) * steps[at - 1]! ** 2 <= spare) at--
    },
  }
}
