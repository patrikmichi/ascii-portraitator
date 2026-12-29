/** Where the subject is, one byte per photo pixel: 255 is subject, 0 is background. */
export interface Mask {
  width: number
  height: number
  data: Uint8Array
}

/** A mask as a provider hands it over, with what the page would otherwise have to work out from it. */
export interface CutMask extends Mask {
  /** A copy at the size of the photo's small one. */
  small: Mask
  /** Whether it marks too little of the photo to be a subject. */
  empty: boolean
}

export interface MaskProvider {
  readonly id: string
  readonly label: string
  /** Whether this provider can run here. */
  available(): Promise<boolean>
  /** The mask has the size of the image. Rejects with the signal's reason when aborted. */
  mask(image: ImageData, signal: AbortSignal): Promise<CutMask>
}
