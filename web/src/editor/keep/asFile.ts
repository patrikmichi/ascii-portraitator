/** The kept work as a file, read from the store and without the editor, which may be what failed. */
import { brushing } from '../cutout/mask'
import { savedNodes } from '../document/saved'
import { download } from '../export/files'
import { baseName } from '../export/formats'
import { decodePicture, type Picture } from '../background/picture'
import { decodePhoto } from '../photo'
import { projectExtension, writeProject } from '../project/file'
import { openStore, readEntries, type Entries } from './db'
import { readKept, type PhotoEntry, type Work } from './record'

/** The pixels of a picture, or nothing where its file cannot be opened. */
const opened = (picture: Picture) =>
  decodePicture(picture.file, picture).catch((error: unknown) => void console.warn('A picture of the kept work cannot be opened', error))

async function projectOf({ name, photo, mask, cutout, doc, pictures = {} }: Work) {
  const { photo: decoded } = await decodePhoto(photo, name)
  const picture = doc.picture && (await opened(doc.picture))
  // Decoded, and so written no larger than a project holds; one that cannot be stays the file it is.
  const held: Record<string, ImageData | Picture> = {}
  // One after another: each takes a worker and the pixels of a photo.
  for (const [each, kept] of Object.entries(pictures)) held[each] = (await opened(kept)) ?? kept
  const { recipe, frame, turn, strokes } = doc
  return writeProject(decoded.image, {
    name,
    mask: mask && strokes ? brushing(mask)(strokes) : mask,
    cutout,
    frame,
    turn,
    picture,
    recipe,
    ...savedNodes(doc),
    pictures: held,
  })
}

/** What can be saved of work that makes no project: the photo, which is what cannot be made again. */
function photoOf({ photo }: Entries): { blob: Blob; name: string } | undefined {
  const { blob, name } = (photo ?? {}) as Partial<PhotoEntry>
  if (!(blob instanceof Blob)) return
  const kind = blob.type.split('/')[1] ?? 'png'
  return { blob, name: `${baseName(String(name))}.${kind === 'jpeg' ? 'jpg' : kind}` }
}

/** Downloads it and says whether there was anything to download. */
export async function saveKept(): Promise<'project' | 'photo' | 'nothing'> {
  const db = await openStore()
  try {
    const entries = await readEntries(db)
    const read = readKept(entries)
    if (read.kind === 'work') {
      try {
        download(await projectOf(read.work), `${baseName(read.work.name)}${projectExtension}`)
        return 'project'
      } catch (error) {
        console.warn('No project could be made of the kept work', error)
      }
    }
    const photo = photoOf(entries)
    if (!photo) return 'nothing'
    download(photo.blob, photo.name)
    return 'photo'
  } finally {
    db.close()
  }
}
