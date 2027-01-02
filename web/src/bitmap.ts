/**
 * Every picture from a file is decoded through here: a file can state any size, and a decoder
 * takes the memory for it before it finds that the pixels are not there.
 */

/** Above what phones with 200 megapixels write, which take most of a gigabyte while they are decoded. */
const maxPixels = 16384 * 16384

/** Why a picture that is one is not decoded, in words for whoever chose it. */
export class PictureError extends Error {}

/** The size a WebP states in the header of its first chunk, which each of its three kinds writes its own way. */
function webpSize(bytes: DataView): { width: number; height: number } | undefined {
  const kind = String.fromCharCode(bytes.getUint8(12), bytes.getUint8(13), bytes.getUint8(14), bytes.getUint8(15))
  const short = (at: number) => bytes.getUint16(at, true)
  const long = (at: number) => short(at) + (bytes.getUint8(at + 2) << 16)
  if (kind === 'VP8X') return { width: 1 + long(24), height: 1 + long(27) }
  if (kind === 'VP8 ') return { width: short(26) & 0x3fff, height: short(28) & 0x3fff }
  if (kind === 'VP8L') {
    const bits = bytes.getUint32(21, true)
    return { width: 1 + (bits & 0x3fff), height: 1 + ((bits >>> 14) & 0x3fff) }
  }
}

/** A PNG's, JPEG's or WebP's size as its header states it, read before any pixel is decoded. */
export async function pictureSize(blob: Blob): Promise<{ width: number; height: number } | undefined> {
  const bytes = new DataView(await blob.arrayBuffer())
  const { byteLength } = bytes
  // "RIFF" and "WEBP"
  if (byteLength >= 30 && bytes.getUint32(0) === 0x52494646 && bytes.getUint32(8) === 0x57454250) return webpSize(bytes)
  if (byteLength >= 24 && bytes.getUint32(0) === 0x89504e47 && bytes.getUint32(12) === 0x49484452) {
    return { width: bytes.getUint32(16), height: bytes.getUint32(20) }
  }
  if (byteLength < 4 || bytes.getUint16(0) !== 0xffd8) return
  // The segments of a JPEG, up to the frame header, which holds the size. Stray bytes between
  // them are passed over, as a decoder does.
  for (let at = 2; at + 9 <= byteLength; ) {
    const marker = bytes.getUint8(at + 1)
    if (bytes.getUint8(at) !== 0xff || marker === 0xff) at += 1
    // Markers that no length follows.
    else if (marker <= 0x01 || (marker >= 0xd0 && marker <= 0xd8)) at += 2
    // The picture's end or its data, with no frame header before them.
    else if (marker === 0xd9 || marker === 0xda) return
    else if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      return { width: bytes.getUint16(at + 7), height: bytes.getUint16(at + 5) }
    } else at += 2 + bytes.getUint16(at + 2)
  }
}

/** Refuses a picture that states too many pixels, or whose size cannot be read. */
export async function checkSize(blob: Blob): Promise<void> {
  const size = await pictureSize(blob)
  // Said as any file that is no picture is: by whoever asked for it.
  if (!size) throw new Error('The size of this picture cannot be read, so it is not opened.')
  if (size.width * size.height > maxPixels) throw new PictureError(`This picture is too large to open. The most is ${Math.floor(maxPixels / 1_000_000)} megapixels.`)
}

export async function boundedBitmap(blob: Blob, options?: ImageBitmapOptions): Promise<ImageBitmap> {
  await checkSize(blob)
  return createImageBitmap(blob, options)
}
