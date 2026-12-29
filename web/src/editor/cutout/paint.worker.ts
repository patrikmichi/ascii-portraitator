/** Paints brush strokes over a mask off the page's thread, which a large one holds up. */
import { brushing, full, type Stroke } from './mask'

export interface PaintJob {
  /** The mask to paint over, sent when it is another one than before. Without pixels it is a full one. */
  base?: { width: number; height: number; data?: Uint8Array | undefined }
  strokes: readonly Stroke[]
}

let brush: ReturnType<typeof brushing>

self.onmessage = ({ data: { base, strokes } }: MessageEvent<PaintJob>) => {
  if (base) brush = brushing(base.data ? { ...base, data: base.data } : full(base))
  const mask = brush(strokes)
  self.postMessage(mask, { transfer: [mask.data.buffer as ArrayBuffer] })
}
