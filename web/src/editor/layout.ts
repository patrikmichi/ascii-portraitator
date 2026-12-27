/** Where the looks have a place of their own beside no stage column: a short, wide screen, or a narrow one. */
export const shortScreen = '(height <= 480px) and (width >= 560px)'
/** A phone held upright or a small window, where the panels are stacked. */
export const stackedScreen = `(width <= 760px) and (not (${shortScreen}))`
export const looksElsewhere = `(width <= 760px), ${shortScreen}`

/**
 * Moves the focus to a button that takes over from one that has just gone. The ring shows only
 * to the keyboard, and no tooltip does until the user comes to the button again.
 */
export function moveFocus(button: HTMLElement, keyboard: boolean): void {
  button.dataset.quiet = ''
  button.addEventListener('blur', () => delete button.dataset.quiet, { once: true })
  button.focus({ preventScroll: true, focusVisible: keyboard } as FocusOptions)
}
