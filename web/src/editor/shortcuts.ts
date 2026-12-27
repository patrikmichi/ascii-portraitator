export const modifier = /Mac|iP(hone|ad)/.test(globalThis.navigator?.userAgent ?? '') ? '⌘' : 'Ctrl'

/** The keys the editor listens for, as the list of them shows them. */
export const shortcuts: readonly { action: string; keys: readonly string[] }[] = [
  { action: 'Undo', keys: [modifier, 'Z'] },
  { action: 'Redo', keys: [modifier, 'Shift', 'Z'] },
  { action: 'Export', keys: [modifier, 'E'] },
  { action: 'Paste a photo', keys: [modifier, 'V'] },
  { action: 'Close the brush or the looks', keys: ['Esc'] },
]
