/**
 * What is kept of the work, and how it is read back: the settings as a project file holds them,
 * checked by the same readers, with what only the open editor knows beside them.
 */
import { parseRecipe } from '../../effects'
import type { Mask } from '../../masking/types'
import type { Picture } from '../background/picture'
import type { Stroke } from '../cutout/mask'
import { showing, viewOf } from '../document/state'
import { readBranches, savedBranches } from '../flow/branches'
import { nodeIds } from '../flow/merges'
import { readPositions, renumbered } from '../flow/positions'
import type { Doc, Source } from '../history'
import { checkedFrame, checkedTurn } from '../project/file'
import type { Entries } from './db'

/**
 * Raised when what is stored can no longer be read by an editor of this number. Work without
 * merges is kept under 1, which the editors before them read.
 */
const version = 2

export interface Work {
  name: string
  /** The photo's file as it was opened. */
  photo: Blob
  mask: Mask | undefined
  cutout: boolean
  doc: Doc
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
  const { branches, positions } = viewOf(doc)!
  return {
    version: branches.merges ? version : 1,
    photo,
    cutout,
    frame: doc.frame,
    turn: doc.turn,
    strokes: doc.strokes,
    picture: doc.picture !== undefined,
    ...savedBranches(branches),
    sources: branches.list.map(({ source }) => source),
    strengths: branches.list.map(({ strength }) => strength ?? null),
    positions: renumbered(positions, nodeIds(branches)),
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

function readWork(entries: Entries, settings: Fields): { work: Work; id: string } {
  const { id, name, blob } = entries.photo as Fields
  check(typeof id === 'string' && id === settings.photo && typeof name === 'string' && blob instanceof Blob)
  const sources = settings.sources
  const strengths = settings.strengths
  check(Array.isArray(sources) && Array.isArray(strengths))
  let at = 0
  const branches = readBranches(settings, () => readSource(sources[at++]))
  const list = branches.list.map((branch, i) => {
    const strength = readStrength(strengths[i])
    return strength ? { ...branch, strength } : branch
  })
  const selected = list.find((branch) => branch.id === branches.selected)!
  const positions = readPositions(settings.positions)
  const bare: Doc = {
    recipe: selected.recipe,
    source: selected.source,
    strength: selected.strength,
    bypassed: selected.bypassed,
    frame: checkedFrame(settings.frame),
    turn: checkedTurn(settings.turn),
    strokes: readStrokes(settings.strokes),
    picture: settings.picture ? readPicture(entries.picture) : undefined,
  }
  let mask: Mask | undefined
  const stored = entries.mask as Fields | undefined
  // The mask of a photo that is gone says nothing about this one.
  if (stored?.photo === id) {
    const { width, height, data } = stored
    check(finite(width) && finite(height) && data instanceof Uint8Array && data.length === width * height)
    mask = { width, height, data }
  }
  const work = {
    name,
    photo: blob,
    mask,
    cutout: settings.cutout === true,
    // One recipe with no node moved needs no canvas.
    doc: list.length > 1 || Object.keys(positions).length ? showing(bare, { ...branches, list }, positions) : bare,
  }
  return { work, id }
}

export function readKept(entries: Entries): Read {
  const settings = entries.settings as Fields | undefined
  if (settings === undefined) return { kind: 'none' }
  if (typeof settings?.version === 'number' && settings.version > version) return { kind: 'newer' }
  try {
    check(settings.version === 1 || settings.version === version)
    return { kind: 'work', ...readWork(entries, settings) }
  } catch (error) {
    console.warn('The kept work cannot be read', error)
    return { kind: 'damaged' }
  }
}
