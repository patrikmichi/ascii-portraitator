/** The bundled portraits. Their licenses are beside them in `public/samples`. */
export const samples = [
  { id: 'curls', name: 'Back light', description: 'Woman with curly hair', mask: 'curls-mask.png' },
  { id: 'grey-studio', name: 'Grey studio', description: 'Man with glasses' },
  { id: 'studio-suit', name: 'Studio portrait', description: 'Woman in an orange suit' },
] as const

export type Sample = (typeof samples)[number]

export const sampleUrl = ({ id }: Sample): string => `${import.meta.env.BASE_URL}samples/${id}.jpg`

export const maskUrl = (file: string): string => `${import.meta.env.BASE_URL}samples/${file}`

/** A sample's picture, and the mask that ships with it. Without the mask a model cuts it out. */
export async function readSample(chosen: Sample, signal: AbortSignal): Promise<{ blob: Blob; name: string; mask?: Blob }> {
  const response = await fetch(sampleUrl(chosen), { signal })
  if (!response.ok) throw new Error(`The sample could not be loaded: ${response.status}`)
  const sample = { blob: await response.blob(), name: chosen.name }
  if (!('mask' in chosen)) return sample
  try {
    const mask = await fetch(maskUrl(chosen.mask), { signal })
    if (!mask.ok) throw new Error(`status ${mask.status}`)
    return { ...sample, mask: await mask.blob() }
  } catch (error) {
    signal.throwIfAborted()
    console.warn('The mask of the sample could not be loaded', error)
    return sample
  }
}
