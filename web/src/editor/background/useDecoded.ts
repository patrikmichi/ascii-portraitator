import { useEffect, useState } from 'react'
import { decodePicture, pictureOf, type Picture } from './picture'

/**
 * The pixels of the picture in use, and no other's. Until those of a picture that comes back are
 * decoded, the ones before stay, and `waiting` says so. A picture that cannot be decoded is
 * `lost`, which `onLost` is told, and has no pixels. `show` hands over pixels at hand.
 */
export function useDecoded(picture: Picture | undefined, onLost: () => void) {
  const [pixels, show] = useState<ImageData>()
  const [failed, setFailed] = useState<Picture>()
  const lost = picture !== undefined && picture === failed
  if ((!picture || lost) && pixels) show(undefined)
  const waiting = picture !== undefined && !lost && (!pixels || pictureOf(pixels) !== picture)
  useEffect(() => {
    if (!waiting) return
    let wanted = true
    decodePicture(picture.file, picture).then(
      (next) => wanted && show(next),
      (error) => {
        if (!wanted) return
        console.warn('The background picture could not be decoded again', error)
        setFailed(picture)
        onLost()
      },
    )
    return () => void (wanted = false)
  }, [picture, waiting, onLost])
  return { pixels: picture && !lost ? pixels : undefined, waiting, lost, show }
}
