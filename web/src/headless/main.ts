import { drawTestPattern } from './testPattern'

/** The photo and result URLs each work once. */
interface Job {
  photo: string
  result: string
  size: number
}

interface Report {
  renderer: string
  milliseconds: number
}

declare global {
  interface Window {
    portraitator: { run(job: Job): Promise<Report> }
  }
}

async function run({ photo, result, size }: Job): Promise<Report> {
  const input = await fetch(photo)
  if (!input.ok) throw new Error(`photo request failed: ${input.status}`)
  // Color conversion would change pixel values from one display profile to another.
  const image = await createImageBitmap(await input.blob(), {
    colorSpaceConversion: 'none',
    premultiplyAlpha: 'none',
  })

  const start = performance.now()
  // The full image is assembled and encoded in main memory, not on the GPU.
  const canvas = new OffscreenCanvas(size, size)
  const target = canvas.getContext('2d', { willReadFrequently: true })
  if (!target) throw new Error(`cannot create a ${size}px canvas`)
  const renderer = drawTestPattern(target, image)
  const png = await canvas.convertToBlob({ type: 'image/png' })
  const milliseconds = Math.round(performance.now() - start)

  const posted = await fetch(result, { method: 'POST', body: png })
  if (!posted.ok) throw new Error(`result request failed: ${posted.status}`)
  return { renderer, milliseconds }
}

window.portraitator = { run }
