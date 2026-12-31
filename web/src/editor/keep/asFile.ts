/** The kept work as a file, read from the store and without the editor, which may be what failed. */
import { brushing } from '../cutout/mask'
import { viewOf } from '../document/state'
import { savedBranches } from '../flow/branches'
import { nodeIds } from '../flow/merges'
import { renumbered } from '../flow/positions'
import { download } from '../export/files'
import { baseName } from '../export/formats'
import { decodePicture } from '../background/picture'
import { decodePhoto } from '../photo'
import { projectExtension, writeProject } from '../project/file'
import { openStore, readEntries, type Entries } from './db'
import { readKept, type PhotoEntry, type Work } from './record'

async function projectOf({ name, photo, mask, cutout, doc }: Work) {
  const { photo: decoded } = await decodePhoto(photo, name)
  const picture = doc.picture && (await decodePicture(doc.picture.file, doc.picture))
  const { recipe, frame, turn, strokes } = doc
  const { branches, positions } = viewOf(doc)!
  return writeProject(decoded.image, {
    name,
    mask: mask && strokes ? brushing(mask)(strokes) : mask,
    cutout,
    frame,
    turn,
    picture,
    recipe,
    ...(doc.canvas && {
      branches: savedBranches(branches),
      positions: renumbered(positions, nodeIds(branches)),
    }),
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
