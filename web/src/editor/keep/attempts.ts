/**
 * Counts the times the kept work was brought back without the editor then holding up, so that
 * work which breaks it is not brought back over and over.
 */
const key = 'portraitator-restore'
let broken = false

export function failures(): number {
  try {
    return Number(localStorage.getItem(key)) || 0
  } catch {
    return 0
  }
}

function write(count: number) {
  try {
    if (count) localStorage.setItem(key, String(count))
    else localStorage.removeItem(key)
  } catch {
    // Without storage there is no kept work to loop on either.
  }
}

export const trying = (): void => write(failures() + 1)

/** The interface failed, so this visit does not count as one that held up. */
export const brokeDown = (): void => void (broken = true)

export const heldUp = (): void => {
  if (!broken) write(0)
}

export const forgetAttempts = (): void => write(0)
