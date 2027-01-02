/**
 * What is kept of the work, and how it is read back: the settings as a project file holds them,
 * checked by the same readers, with what only the open editor knows beside them.
 */
import { parseRecipe } from '../../effects'
import type { Mask } from '../../masking/types'
import type { Picture } from '../background/picture'
import type { Stroke } from '../cutout/mask'
import { plainOf, readCanvas, readMarks } from '../document/saved'
import { marksOf, showing, withCanvas } from '../document/state'
import { readBranches, readPositions } from '../document/old'
import type { Doc, Source } from '../history'
import { checkedFrame, checkedTurn } from '../project/file'
import type { Entries } from './db'

/**
 * Raised when what is stored can no longer be read by an editor of this number. One recipe is kept
 * under 1, which the editors before the canvas read, and a canvas under 3.
 */
const version = 3

export interface Work {
  name: string
  /** The photo's file as it was opened. */
  photo: Blob
  mask: Mask | undefined
  cutout: boolean
  doc: Doc
  /** The pictures that image nodes name, by those names. */
  pictures?: Record<string, Picture> | undefined
}

export type Read = { kind: 'none' } | { kind: 'work'; work: Work; id: string } | { kind: 'newer' | 'damaged' }

export interface PhotoEntry {
  id: string
  name: string
  blob: Blob
}

export interface MaskEntry extends Mask {
  photo: string
}

export function settingsEntry({ doc, cutout }: Pick<Work, 'doc' | 'cutout'>, photo: string) {
  const plain = plainOf(doc)
  return {
    version: plain ? 1 : version,
    photo,
    cutout,
    frame: doc.frame,
    turn: doc.turn,
    strokes: doc.strokes,
    picture: doc.picture !== undefined,
    ...(plain
      ? {
          branches: [doc.recipe],
          selected: 0,
          ...(plain.bypassed?.length && { bypassed: [plain.bypassed] }),
          sources: [doc.source],
          strengths: [doc.strength ?? null],
          positions: plain.positions,
        }
      : { canvas: doc.canvas, marks: marksOf(doc) }),
  }
}

type Fields = Record<string, unknown>

function check(held: unknown): asserts held {
  if (!held) throw new Error('The kept work is damaged.')
}

const finite = (value: unknown): value is number => Number.isFinite(value)

function readSource(value: unknown): Source {
  const { kind, id, opened } = value as Fields
  check((kind === 'look' || kind === 'preset' || kind === 'opened') && typeof id === 'string')
  if (opened === undefined) return { kind, id }
  const { name, recipe } = opened as Fields
  check(typeof name === 'string')
  return { kind, id, opened: { name, recipe: parseRecipe(recipe) } }
}

function readStrength(value: unknown): Doc['strength'] {
  if (value === null) return
  const { value: percent, full } = value as Fields
  check(finite(percent) && typeof full === 'object' && full !== null && Object.values(full).every(finite))
  return { value: percent, full: full as Record<string, number> }
}

function readStrokes(value: unknown): readonly Stroke[] | undefined {
  if (value === undefined) return
  check(Array.isArray(value))
  return value.map((stroke) => {
    const { erase, radius, points } = stroke as Fields
    check(typeof erase === 'boolean' && finite(radius) && radius > 0)
    check(Array.isArray(points) && points.length % 2 === 0 && points.every(finite))
    return { erase, radius, points }
  })
}

function readPicture(value: unknown): Picture {
  const { file, tone, shape } = value as Fields
  check(file instanceof Blob && (tone === undefined || finite(tone)) && finite(shape))
  return { file, tone, shape }
}

/** What all kept work holds of a document, beside its nodes. */
const readPhotoSettings = (entries: Entries, settings: Fields) => ({
  frame: checkedFrame(settings.frame),
  turn: checkedTurn(settings.turn),
  strokes: readStrokes(settings.strokes),
  picture: settings.picture ? readPicture(entries.picture) : undefined,
})

/** A document kept as one recipe, or as the branches of before. */
function readBranched(entries: Entries, settings: Fields): Doc {
  const { sources, strengths } = settings
  check(Array.isArray(sources) && Array.isArray(strengths))
  let at = 0
  const branches = readBranches(settings, () => readSource(sources[at++]))
  const list = branches.list.map((branch, i) => {
    const strength = readStrength(strengths[i])
    return strength ? { ...branch, strength } : branch
  })
  const { recipe, source, strength, bypassed } = list.find((branch) => branch.id === branches.selected)!
  const positions = readPositions(settings.positions)
  const bare: Doc = { recipe, source, strength, bypassed, ...readPhotoSettings(entries, settings) }
  // One recipe with no node moved needs no canvas.
  return list.length > 1 || Object.keys(positions).length ? showing(bare, { ...branches, list }, positions) : bare
}

function readCanvased(entries: Entries, settings: Fields): Doc {
  const canvas = readCanvas(settings.canvas)
  const marks = readMarks(settings.marks, (mark) => ({
    ...(mark.source !== undefined && { source: readSource(mark.source) }),
    ...(mark.strength !== undefined && { strength: readStrength(mark.strength) }),
  }))
  // A canvas with no style node has no settings of its own for Studio to show.
  const none: Doc = { recipe: parseRecipe({ version: 1, style: { id: 'ascii' } }), source: { kind: 'look', id: '' } }
  return withCanvas({ ...none, ...readPhotoSettings(entries, settings) }, canvas, marks)
}

function readWork(entries: Entries, settings: Fields): { work: Work; id: string } {
  const { id, name, blob } = entries.photo as Fields
  check(typeof id === 'string' && id === settings.photo && typeof name === 'string' && blob instanceof Blob)
  const doc = settings.version === version ? readCanvased(entries, settings) : readBranched(entries, settings)
  let mask: Mask | undefined
  const stored = entries.mask as Fields | undefined
  // The mask of a photo that is gone says nothing about this one.
  if (stored?.photo === id) {
    const { width, height, data } = stored
    check(finite(width) && finite(height) && data instanceof Uint8Array && data.length === width * height)
    mask = { width, height, data }
  }
  const pictures = entries.pictures ? Object.fromEntries(Object.entries(entries.pictures as Fields).map(([each, held]) => [each, readPicture(held)])) : undefined
  return { work: { name, photo: blob, mask, cutout: settings.cutout === true, doc, ...(pictures && { pictures }) }, id }
}

export function readKept(entries: Entries): Read {
  const settings = entries.settings as Fields | undefined
  if (settings === undefined) return { kind: 'none' }
  if (typeof settings?.version === 'number' && settings.version > version) return { kind: 'newer' }
  try {
    check([1, 2, version].includes(settings.version as number))
    return { kind: 'work', ...readWork(entries, settings) }
  } catch (error) {
    console.warn('The kept work cannot be read', error)
    return { kind: 'damaged' }
  }
}
