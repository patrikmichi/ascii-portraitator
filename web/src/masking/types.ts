/** Where the subject is, one byte per photo pixel: 255 is subject, 0 is background. */
export interface Mask {
  width: number
  height: number
  data: Uint8Array
}

export interface MaskProvider {
  readonly id: string
  readonly label: string
  /** Whether this provider can run here. */
  available(): Promise<boolean>
  /** The mask has the size of the image. Rejects with the signal's reason when aborted. */
  mask(image: ImageData, signal: AbortSignal): Promise<Mask>
}
