export const modifier = /Mac|iP(hone|ad)/.test(globalThis.navigator?.userAgent ?? '') ? '⌘' : 'Ctrl'

/** The keys the editor listens for, as the list of them shows them. */
export const shortcuts: readonly { action: string; keys: readonly string[] }[] = [
  { action: 'Undo', keys: [modifier, 'Z'] },
  { action: 'Redo', keys: [modifier, 'Shift', 'Z'] },
  { action: 'Export', keys: [modifier, 'E'] },
  { action: 'Zoom in', keys: [modifier, '+'] },
  { action: 'Zoom out', keys: [modifier, '-'] },
  { action: 'Fit the picture', keys: [modifier, '0'] },
  { action: 'Paste a photo', keys: [modifier, 'V'] },
  { action: 'Show the photo while held', keys: ['\\'] },
  { action: 'Add a text', keys: ['T'] },
  { action: 'Play or pause the motion', keys: ['Space'] },
  { action: 'In Flow, move the selected node, further with Shift', keys: ['Arrows'] },
  { action: 'In Flow, delete the focused node', keys: ['Delete'] },
  { action: 'Move the chosen text, further with Shift', keys: ['Arrows'] },
  { action: 'Delete the chosen text', keys: ['Delete'] },
  { action: 'Keep the crop', keys: ['Enter'] },
  { action: 'Close the crop, brush or looks', keys: ['Esc'] },
]
