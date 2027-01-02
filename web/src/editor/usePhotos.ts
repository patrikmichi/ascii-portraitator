import { useCallback, useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import type { Turn } from '../engine'
import { PictureError } from '../bitmap'
import { importedProvider } from '../masking'
import { runJob } from '../masking/background'
import { faceQuarter, type Quarter } from '../portrait'
import type { Opening } from './cutout/stale'
import { acceptedTypes, decodePhoto, withFaces, type LoadedPhoto } from './photo'
import type { Mask } from '../masking/types'
import { ProjectError, readProject, type Project } from './project/file'
import { readSample, samples, type Sample } from './samples'

const unreadable = 'This file could not be opened. Choose a PNG, JPEG or WebP.'

/** Without the mask the sample is shown whole until a model has cut it out. */
async function readyMask(file: Blob | undefined, image: ImageData, signal: AbortSignal) {
  if (!file) return
  try {
    return await importedProvider(file).mask(image, signal)
  } catch (error) {
    signal.throwIfAborted()
    console.warn('The mask of the sample could not be read', error)
  }
}

/** A photo as it is open. It keeps its `opening` while more is found out about it. */
export type OpenPhoto = LoadedPhoto & { opening: Opening }

/** The opened photo, and until there is one, a sample for the thumbnails. */
export function usePhotos(announce: (message: string) => void) {
  const [current, setCurrent] = useState<OpenPhoto>()
  const [sample, setSample] = useState<LoadedPhoto>()
  const [opening, setOpening] = useState(false)
  const [problem, setProblem] = useState('')
  /** Whether the sample the editor opened with is still to be told apart from the user's photo. */
  const [introducing, setIntroducing] = useState(false)
  const [starting, setStarting] = useState(true)
  /** The file being opened, and the photo whose faces are being looked for. */
  const reading = useRef<AbortController>(undefined)
  const detecting = useRef<AbortController>(undefined)
  /** The quarter turns that stand the photo as it is shown. */
  const [quarter, setQuarter] = useState<Quarter>(0)
  const lookFor = useCallback((turn: Turn | undefined) => setQuarter(faceQuarter(turn)), [])
  /** Whether the faces are being looked for again, the photo having been turned. */
  const looking = current !== undefined && !current.seeking && (current.facesAt ?? 0) !== quarter

  useEffect(() => {
    if (!looking) return
    const abort = new AbortController()
    withFaces(current, abort.signal, quarter).then(
      // The answer for a photo or a turn that is no longer shown is dropped.
      (found) => setCurrent((now) => (abort.signal.aborted || now !== current ? now : found)),
      () => {},
    )
    return () => abort.abort()
  }, [looking, current, quarter])

  useEffect(() => {
    const abort = new AbortController()
    const load = async () => {
      const { blob, name, mask } = await readSample(samples[0], abort.signal)
      const decoded = await decodePhoto(blob, name)
      const [found, ready] = await Promise.all([withFaces(decoded, abort.signal), readyMask(mask, decoded.photo.image, abort.signal)])
      if (abort.signal.aborted) return
      const loaded = { ...found, ready }
      setSample(loaded)
      // The editor opens on the sample, unless something else was asked for meanwhile.
      if (reading.current) return
      setCurrent({ ...loaded, opening: Symbol() })
      setIntroducing(true)
    }
    // Without it the gallery keeps its placeholders, and opening a photo still works.
    load()
      .catch((error) => abort.signal.aborted || console.warn('The sample photo could not be loaded', error))
      .finally(() => abort.signal.aborted || setStarting(false))
    return () => abort.abort()
  }, [])

  const load = useCallback(
    /** Resolves to whether the photo is shown; to nothing where another was asked for meanwhile. */
    async <Saved extends { mask: Mask | undefined }>(
      read: (signal: AbortSignal) => Promise<{ blob: Blob; name: string; mask?: Blob; project?: Saved }>,
      /** Told of a project's settings before its photo is shown. */
      restore?: (project: Saved, image: ImageData) => void,
      /** A photo that comes back says nothing about its size, which it said when it was opened. */
      back = false,
    ) => {
      reading.current?.abort()
      const { signal } = (reading.current = new AbortController())
      let detection: AbortSignal | undefined
      setOpening(true)
      setProblem('')
      try {
        const { blob, name, mask, project } = await read(signal)
        if (!acceptedTypes.includes(blob.type)) throw new Error(`The type ${blob.type} is not accepted`)
        const decoded = await decodePhoto(blob, name)
        const ready = await readyMask(mask, decoded.photo.image, signal)
        const saved = project?.mask && (await runJob({ kind: 'take', mask: project.mask }, signal))
        const loaded = { ...decoded, ready, saved }
        signal.throwIfAborted()
        // Only a photo that has decoded replaces the one whose faces are being looked for.
        detecting.current?.abort()
        detection = (detecting.current = new AbortController()).signal
        if (project) restore?.(project, loaded.photo.image)
        const opening = Symbol()
        setCurrent({ ...loaded, opening })
        setIntroducing(false)
        setOpening(false)
        announce(`Photo opened: ${name}`)
        if (decoded.scaled && !back) {
          const { width, height } = loaded.photo.image
          toast.info(`Large photo scaled to ${width} × ${height} pixels.`)
        }
        const found = await withFaces(loaded, detection)
        detection.throwIfAborted()
        setCurrent({ ...found, opening })
        return true
      } catch (error) {
        if ((detection ?? signal).aborted) return
        console.warn('The photo could not be opened', error)
        setOpening(false)
        const reason = error instanceof ProjectError || error instanceof PictureError ? error.message : unreadable
        setProblem(reason)
        toast.error(reason)
        return false
      }
    },
    [announce],
  )

  const openFile = useCallback((file: File) => void load(async () => ({ blob: file, name: file.name })), [load])

  const openProject = useCallback(
    (file: File, restore: (project: Project, image: ImageData) => void) =>
      void load(async () => {
        const project = await readProject(file)
        return { blob: project.photo, name: project.name, project }
      }, restore),
    [load],
  )

  /** Opens the photo of the kept work, unless another has been asked for by then. */
  const openKept = useCallback(
    (work: { name: string; photo: Blob; mask: Mask | undefined }, arrive: (image: ImageData) => void) =>
      load(
        async () => ({ blob: work.photo, name: work.name, project: work }),
        (_, image) => arrive(image),
        true,
      ),
    [load],
  )

  const openSample = useCallback(
    (chosen: Sample) => {
      // The gallery's sample is ready, faces included.
      if (chosen === samples[0] && sample) {
        reading.current?.abort()
        detecting.current?.abort()
        setOpening(false)
        setProblem('')
        setCurrent({ ...sample, opening: Symbol() })
        setIntroducing(false)
        announce(`Photo opened: ${sample.name}`)
        return
      }
      void load((signal) => readSample(chosen, signal))
    },
    [load, sample, announce],
  )

  const dismissIntro = useCallback(() => setIntroducing(false), [])

  return {
    current,
    sample,
    opening: opening || (starting && !current),
    problem,
    introducing,
    dismissIntro,
    openFile,
    openProject,
    openSample,
    openKept,
    lookFor,
    looking,
  }
}
