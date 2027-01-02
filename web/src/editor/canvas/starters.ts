/** Canvases to start from, and the paper that one of them lays over the portrait, drawn here. */
import { parseGraph } from '../../effects'
import { usualSoftness, type Bitmap, type Graph } from '../../engine'

const photo = { id: 'photo', type: 'photo' }
const style = (id: string, input: string, of: string) => ({ id, type: 'style', input, style: { id: of } })
const graph = (output: string, nodes: readonly object[]) => parseGraph({ version: 3, nodes: [photo, ...nodes], output })

export interface Example {
  name: string
  /** The canvas, around the picture of paper where it needs one. */
  graph(paper: string | undefined): Graph
  needsPaper?: boolean
}

export const examples: readonly Example[] = [
  {
    name: 'Two styles, split at the person',
    graph: () =>
      graph('merge', [
        // The whole photo, so that there is a picture behind the person also once they are cut out.
        { ...style('behind', 'photo', 'halftone'), area: 'all' },
        style('person', 'photo', 'ascii'),
        { id: 'mask', type: 'mask', source: 'person', invert: false, softness: usualSoftness.person },
        { id: 'merge', type: 'merge', inputs: [{ from: 'behind' }, { from: 'person', mask: 'mask' }] },
      ]),
  },
  {
    name: 'Paper texture over a portrait',
    needsPaper: true,
    graph: (paper) =>
      graph('merge', [
        style('drawn', 'photo', 'dither'),
        { id: 'paper', type: 'image', ...(paper !== undefined && { picture: paper }), fit: 'cover', x: 0.5, y: 0.5, size: 1 },
        { id: 'merge', type: 'merge', inputs: [{ from: 'drawn' }, { from: 'paper', blend: 'multiply', opacity: 0.9 }] },
      ]),
  },
  {
    name: 'A style on a style',
    graph: () => graph('second', [style('first', 'photo', 'mosaic'), style('second', 'first', 'ascii')]),
  },
]

/** Warm paper with grain and short fibres, the same at every call. */
export function paper(size = 1024): Bitmap {
  let seed = 7
  const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647
  const shade = new Float32Array(size * size)
  for (let i = 0; i < shade.length; i++) shade[i] = (random() - 0.5) * 26
  for (let fibre = 0; fibre < size * 3; fibre++) {
    let x = random() * size
    let y = random() * size
    const angle = random() * Math.PI
    const dark = (random() - 0.65) * 60
    for (let step = 6 + random() * 18; step > 0; step--) {
      shade[(Math.floor(y + size) % size) * size + (Math.floor(x + size) % size)]! += dark
      x += Math.cos(angle)
      y += Math.sin(angle)
    }
  }
  const data = new Uint8ClampedArray(size * size * 4).fill(255)
  for (let i = 0; i < shade.length; i++) data.set([236 + shade[i]!, 226 + shade[i]!, 206 + shade[i]!], i * 4)
  return { width: size, height: size, data }
}
