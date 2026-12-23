export interface StyleGroup {
  id: string
  label: string
  /** Style ids, in the order to list them. */
  styles: readonly string[]
}

/** The styles by kind, which galleries and listings show them under. Each style is in one group. */
export const styleGroups: readonly StyleGroup[] = [
  {
    id: 'characters',
    label: 'Characters',
    styles: ['ascii', 'edge-ascii', 'braille', 'half-block', 'full-block', 'word-fill', 'falling-code', 'typewriter'],
  },
  { id: 'pixels', label: 'Pixels and lights', styles: ['pixel', 'dither', 'led'] },
  {
    id: 'print',
    label: 'Print',
    styles: ['halftone', 'cmyk-halftone', 'risograph', 'poster-ink', 'stipple', 'woodcut', 'comic', 'paper-cut'],
  },
  {
    id: 'lines',
    label: 'Lines',
    styles: ['engraved', 'scanlines', 'wave-lines', 'spiral', 'flow-lines', 'contour-map', 'concentric-rings'],
  },
  {
    id: 'shapes',
    label: 'Shapes',
    styles: ['low-poly', 'stained-glass', 'triangles', 'circle-packing', 'hex-mosaic', 'voxel'],
  },
  { id: 'craft', label: 'Craft', styles: ['toy-bricks', 'cross-stitch', 'knit', 'fuse-beads', 'mosaic'] },
  { id: 'drawn', label: 'Drawn', styles: ['oil-paint', 'pencil-sketch', 'crosshatch'] },
]
