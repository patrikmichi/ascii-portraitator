import { useCallback, useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { importedProvider } from '../masking'
import { acceptedTypes, decodePhoto, withFaces, type LoadedPhoto } from './photo'
import { ProjectError, readProject, type Project } from './project/file'
import { maskUrl, samples, sampleUrl, type Sample } from './samples'

const unreadable = 'This file could not be opened. Choose a PNG, JPEG or WebP.'

/** Without the mask the sample is shown whole until a model has cut it out. */
async function readyMask(image: ImageData, signal: AbortSignal) {
  try {
    const response = await fetch(maskUrl(samples[0].mask), { signal })
    if (!response.ok) throw new Error(`status ${response.status}`)
    return await importedProvider(await response.blob()).mask(image, signal)
  } catch (error) {
    signal.throwIfAborted()
    console.warn('The mask of the sample could not be loaded', error)
  }
}

/** The opened photo, and until there is one, a sample for the thumbnails. */
export function usePhotos(announce: (message: string) => void) {
  const [current, setCurrent] = useState<LoadedPhoto>()
  const [sample, setSample] = useState<LoadedPhoto>()
  const [opening, setOpening] = useState(false)
  const [problem, setProblem] = useState('')
  /** The file being opened, and the photo whose faces are being looked for. */
  const reading = useRef<AbortController>(undefined)
  const detecting = useRef<AbortController>(undefined)

  useEffect(() => {
    const abort = new AbortController()
    const load = async () => {
      const response = await fetch(sampleUrl(samples[0]))
      if (!response.ok) return
      const decoded = await decodePhoto(await response.blob(), samples[0].name)
      const [found, ready] = await Promise.all([withFaces(decoded, abort.signal), readyMask(decoded.photo.image, abort.signal)])
      if (!abort.signal.aborted) setSample({ ...found, ready })
    }
    // Without it the gallery keeps its placeholders, and opening a photo still works.
    load().catch((error) => abort.signal.aborted || console.warn('The sample photo could not be loaded', error))
    return () => abort.abort()
  }, [])

  const load = useCallback(
    async (
      read: (signal: AbortSignal) => Promise<{ blob: Blob; name: string; project?: Project }>,
      /** Told of a project's settings before its photo is shown. */
      restore?: (project: Project, image: ImageData) => void,
    ) => {
      reading.current?.abort()
      const { signal } = (reading.current = new AbortController())
      let detection: AbortSignal | undefined
      setOpening(true)
      setProblem('')
      try {
        const { blob, name, project } = await read(signal)
        if (!acceptedTypes.includes(blob.type)) throw new Error(`The type ${blob.type} is not accepted`)
        const decoded = await decodePhoto(blob, name)
        const loaded = { ...decoded, saved: project?.mask }
        signal.throwIfAborted()
        // Only a photo that has decoded replaces the one whose faces are being looked for.
        detecting.current?.abort()
        detection = (detecting.current = new AbortController()).signal
        if (project) restore?.(project, loaded.photo.image)
        setCurrent(loaded)
        setOpening(false)
        announce(`Photo opened: ${name}`)
        if (decoded.scaled) {
          const { width, height } = loaded.photo.image
          toast.info(`Large photo scaled to ${width} × ${height} pixels.`)
        }
        const found = await withFaces(loaded, detection)
        detection.throwIfAborted()
        setCurrent(found)
      } catch (error) {
        if ((detection ?? signal).aborted) return
        console.warn('The photo could not be opened', error)
        setOpening(false)
        const reason = error instanceof ProjectError ? error.message : unreadable
        setProblem(reason)
        toast.error(reason)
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

  const openSample = useCallback(
    (chosen: Sample) => {
      // The gallery's sample is ready, faces included.
      if (chosen === samples[0] && sample) {
        reading.current?.abort()
        detecting.current?.abort()
        setOpening(false)
        setProblem('')
        setCurrent(sample)
        announce(`Photo opened: ${sample.name}`)
        return
      }
      void load(async (signal) => {
        const response = await fetch(sampleUrl(chosen), { signal })
        if (!response.ok) throw new Error(`The sample could not be loaded: ${response.status}`)
        return { blob: await response.blob(), name: chosen.name }
      })
    },
    [load, sample, announce],
  )

  return { current, sample, opening, problem, openFile, openProject, openSample }
}
