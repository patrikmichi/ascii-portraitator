/** RGBA pixels with straight alpha, rows from the top. `ImageData` is one. */
export interface Bitmap {
  width: number
  height: number
  data: Uint8ClampedArray
}

/** A rectangle in photo pixels. It may reach outside the photo. */
export interface Rect {
  x: number
  y: number
  width: number
  height: number
}
