/** Finished pictures, as the page and the drawing worker both handle them. */

/** Pixels, or a picture that has stayed on the GPU. */
export type Picture = ImageData | ImageBitmap

export function supportsWebGl2(): boolean {
  if (typeof OffscreenCanvas === 'undefined') return false
  const gl = new OffscreenCanvas(1, 1).getContext('webgl2')
  gl?.getExtension('WEBGL_lose_context')?.loseContext()
  return gl !== null
}

/** Makes the canvas the picture's size and shows it. */
export function paint(target: HTMLCanvasElement | OffscreenCanvas, picture: Picture): void {
  if (target.width !== picture.width || target.height !== picture.height) {
    target.width = picture.width
    target.height = picture.height
  }
  const context = target.getContext('2d') as CanvasRenderingContext2D
  if (typeof ImageData !== 'undefined' && picture instanceof ImageData) return context.putImageData(picture, 0, 0)
  // Replaces what was there, clear pixels included.
  context.globalCompositeOperation = 'copy'
  context.drawImage(picture as ImageBitmap, 0, 0)
}

/** A smaller copy whose shorter edge is `edge`. */
export function shrink(picture: Picture, edge: number): ImageBitmap {
  const scale = Math.min(1, edge / Math.min(picture.width, picture.height))
  const full = new OffscreenCanvas(picture.width, picture.height)
  paint(full, picture)
  const small = new OffscreenCanvas(Math.round(picture.width * scale), Math.round(picture.height * scale))
  const context = small.getContext('2d')!
  context.imageSmoothingQuality = 'high'
  context.drawImage(full, 0, 0, small.width, small.height)
  return small.transferToImageBitmap()
}
