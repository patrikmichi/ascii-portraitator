/** The styles whose references come from the renderer of version 0.4.0, and what they are made of. */
export const ported = [
  'ascii',
  'dense',
  'dither',
  'voxel',
  'pixel',
  'half-block',
  'full-block',
  'braille',
  'halftone',
  'crosshatch',
  'hex-mosaic',
  'poster-ink',
  'scanlines',
]

export const paletteNames = ['white-on-purple', 'purple-on-white', 'black'] as const

export const glyphStyles = ['ascii', 'dense']

export const size = 1400

export const references = new URL('./references/', import.meta.url)
