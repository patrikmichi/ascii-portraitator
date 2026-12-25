/** The bundled portraits. Their licenses are beside them in `public/samples`. */
export const samples = [
  { id: 'curls', name: 'Back light', description: 'Woman with curly hair', mask: 'curls-mask.png' },
  { id: 'grey-studio', name: 'Grey studio', description: 'Man with glasses' },
  { id: 'studio-suit', name: 'Studio portrait', description: 'Woman in an orange suit' },
] as const

export type Sample = (typeof samples)[number]

export const sampleUrl = ({ id }: Sample): string => `${import.meta.env.BASE_URL}samples/${id}.jpg`

export const maskUrl = (file: string): string => `${import.meta.env.BASE_URL}samples/${file}`
