import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { latest, modnetProvider, type MaskProvider } from '../../masking'
import type { Mask } from '../../masking/types'
import type { LoadedPhoto } from '../photo'
import type { OpenPhoto } from '../usePhotos'
import { isEmpty } from './mask'
import { createClaims, keptChoice, type Opening } from './stale'

const key = 'portraitator-cutout'
export const builtIn = 'modnet'

export const cutoutWanted = (): boolean => {
  try {
    return localStorage.getItem(key) !== 'off'
  } catch {
    return true
  }
}

/** Whether the photo's own transparency is its cutout. A mask saved with a project is finer work and wins. */
export const cutByItself = (photo: Pick<LoadedPhoto, 'cutout' | 'saved'> | undefined): boolean =>
  photo !== undefined && photo.cutout && !photo.saved

export type Run =
  | { status: 'idle' }
  | { status: 'running'; received?: number; total?: number }
  | { status: 'cancelled' }
  | { status: 'failed'; download: boolean; reason: string }

/** A model's mask of one photo. */
export interface CutResult {
  image: ImageData
  mask: Mask
  /** Whether the model found no subject. */
  empty: boolean
}

/** A chosen model. A fal.ai one comes with its provider and is good for one opening of the photo it was chosen on. */
type Choice = { model: string; image: ImageData; opening: Opening; remote?: MaskProvider }

/**
 * Cuts the subject out of the open photo, without being asked. Only the newest request lands, and
 * a new photo is never sent to fal.ai.
 */
export function useCutout(photo: OpenPhoto | undefined, providers: readonly MaskProvider[], announce: (message: string) => void) {
  const [on, setWanted] = useState(cutoutWanted)
  const [auto, setAuto] = useState(builtIn)
  const [choice, setChoice] = useState<Choice>()
  const [result, setResult] = useState<CutResult>()
  const [run, setRun] = useState<Run>({ status: 'idle' })
  const [attempt, setAttempt] = useState(0)
  const [queue] = useState(() => latest<Mask | undefined>())
  const [made] = useState(() => new WeakMap<ImageData, Map<string, CutResult>>())
  const turn = useRef(0)

  const image = photo?.photo.image
  const opening = photo?.opening
  const transparent = cutByItself(photo)
  if (choice !== keptChoice(choice, opening)) setChoice(undefined)
  // A project opens with the mask it was saved with, until another is chosen.
  const chosen: Choice | undefined =
    choice && choice.image === image ? choice : photo?.saved ? { model: 'imported', image: image!, opening: opening! } : undefined
  const model = chosen?.model ?? auto
  const opened = useRef(opening)
  opened.current = opening
  /** Masks read from files, each of which may arrive after what it was meant for has gone. */
  const [imports] = useState(() => createClaims(() => opened.current))
  const known = useRef(providers)
  known.current = providers

  const keep = useCallback(
    (from: string, next: CutResult) => {
      let results = made.get(next.image)
      if (!results) made.set(next.image, (results = new Map()))
      results.set(from, next)
      setResult(next)
    },
    [made],
  )

  useEffect(() => {
    const current = ++turn.current
    const stop = () => void queue(async () => undefined).catch(() => {})
    const settle = (next: Run) => {
      stop()
      setRun(next)
    }
    if (!image || !on || transparent) return settle({ status: 'idle' })
    const cached = made.get(image)?.get(model)
    const ready = model === builtIn ? photo?.ready : model === 'imported' ? photo?.saved : undefined
    if (cached || ready) {
      keep(model, cached || { image, mask: ready!, empty: false })
      return settle({ status: 'idle' })
    }
    const report = (next: Run) => current === turn.current && setRun(next)
    const provider = chosen?.remote
      ? chosen.remote
      : model === builtIn
        ? modnetProvider((received, total) => report({ status: 'running', received, total }))
        : known.current.find((each) => each.id === model)
    if (!provider) return settle({ status: 'failed', download: false, reason: 'This model is no longer available.' })
    let downloading = false
    setRun({ status: 'running' })
    queue((signal) => provider.mask(image, signal)).then(
      (mask) => {
        if (current !== turn.current || !mask) return
        keep(model, { image, mask, empty: isEmpty(mask) })
        setRun({ status: 'idle' })
        announce('Cutout ready')
      },
      (error: unknown) => {
        if (current !== turn.current) return
        console.warn('The photo could not be cut out', error)
        const reason = error instanceof Error ? error.message : String(error)
        downloading = /download|fetch|network/i.test(reason)
        setRun({ status: 'failed', download: downloading, reason })
      },
    )
    // The photo object changes when its faces arrive, which is no reason to cut it out again.
  }, [opening, on, transparent, model, attempt])

  const setOn = useCallback((next: boolean) => {
    imports.drop()
    setWanted(next)
    // Sending a photo again takes another choice of fal.ai.
    setChoice((now) => (now?.remote ? undefined : now))
    try {
      localStorage.setItem(key, next ? 'on' : 'off')
    } catch (error) {
      console.warn('The browser could not keep the choice', error)
    }
  }, [imports])

  const choose = useCallback(
    (next: string) => {
      imports.drop()
      setChoice(image && { model: next, image, opening: opening! })
      setAuto(next)
    },
    [image, opening, imports],
  )
  /** Choosing it sends the photo there, so it takes the user's word every time. */
  const send = useCallback(
    (remote: MaskProvider) => {
      imports.drop()
      if (image) setChoice({ model: remote.id, image, opening: opening!, remote })
    },
    [image, opening, imports],
  )
  /**
   * A mask from a file stands in for the model's, under its own name. One read too late, for a
   * photo or a choice that has changed, is dropped, its failure included.
   */
  const supply = useCallback(
    async (read: (image: ImageData) => Promise<Mask>) => {
      if (!image) return
      const current = imports.claim()
      try {
        const mask = await read(image)
        if (!current()) return
        setChoice({ model: 'imported', image, opening: opening! })
        keep('imported', { image, mask, empty: false })
      } catch (error) {
        if (current()) throw error
      }
    },
    [image, opening, imports, keep],
  )
  const retry = useCallback(() => setAttempt((count) => count + 1), [])
  const cancel = useCallback(() => {
    turn.current++
    void queue(async () => undefined).catch(() => {})
    setRun({ status: 'cancelled' })
  }, [queue])

  // A shipped or saved mask is there at once, so that the photo is never shown whole.
  const held = model === builtIn ? photo?.ready : model === 'imported' ? photo?.saved : undefined
  const shipped = useMemo(() => (image && held ? { image, mask: held, empty: false } : undefined), [image, held])
  const latestResult = result && result.image === image ? result : shipped
  const found = on && !transparent ? latestResult : undefined
  return { on, setOn, model, remote: chosen?.remote, choose, send, supply, result: found, kept: latestResult, run, retry, cancel, transparent }
}

export type Cutout = ReturnType<typeof useCutout>
