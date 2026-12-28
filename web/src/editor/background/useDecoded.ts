import { useEffect, useState } from 'react'
import { decodePicture, pictureOf, type Picture } from './picture'

/**
 * The pixels of the picture in use, and no other's. Until those of a picture that comes back are
 * decoded, the ones before stay, and `waiting` says so. `show` hands over pixels at hand.
 */
export function useDecoded(picture: Picture | undefined) {
  const [pixels, show] = useState<ImageData>()
  if (!picture && pixels) show(undefined)
  const waiting = picture !== undefined && (!pixels || pictureOf(pixels) !== picture)
  useEffect(() => {
    if (!waiting) return
    let wanted = true
    decodePicture(picture.file, picture).then(
      (next) => wanted && show(next),
      (error) => console.warn('The background picture could not be decoded again', error),
    )
    return () => void (wanted = false)
  }, [picture, waiting])
  return { pixels: picture && pixels, waiting, show }
}
