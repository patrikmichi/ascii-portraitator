/** Graphs that the harness starts from. */
import { parseGraph } from '../../../src/effects'
import type { Graph } from '../../../src/engine'

type Node = Record<string, unknown>

const photo: Node = { id: 'photo', type: 'photo' }
const style = (id: string, input: string, of: string): Node => ({ id, type: 'style', input, style: { id: of } })
const effect = (id: string, input: string, of: string): Node => ({ id, type: 'effect', input, effect: of })
const over = (id: string, from: string, above: string, mask?: string): Node => ({
  id,
  type: 'merge',
  inputs: [{ from }, { from: above, blend: 'normal', opacity: 0.8, ...(mask && { mask }) }],
})

const graph = (nodes: Node[], output: string): Graph => parseGraph({ version: 3, nodes, output })

export const sample = graph([photo, style('ascii', 'photo', 'ascii')], 'ascii')

/** Two styles merged through the person, a style on that drawn picture, and its effects. */
export const twenty = graph(
  [
    photo,
    { id: 'adjust', type: 'adjust', input: 'photo' },
    style('ascii', 'adjust', 'ascii'),
    effect('grain', 'ascii', 'grain'),
    effect('bloom', 'grain', 'bloom'),
    style('halftone', 'adjust', 'halftone'),
    effect('vignette', 'halftone', 'vignette'),
    { id: 'person', type: 'mask', source: 'person' },
    over('merge', 'bloom', 'vignette', 'person'),
    style('dither', 'merge', 'dither'),
    effect('paper', 'dither', 'paper-texture'),
    { id: 'text', type: 'text', input: 'paper', text: { content: 'Twenty' } },
    { id: 'preview', type: 'preview', input: 'paper' },
    { id: 'switch', type: 'switch', inputs: ['bloom', 'vignette'] },
    { id: 'compare', type: 'compare', inputs: ['photo', 'merge'] },
    { id: 'light', type: 'mask', source: 'light', input: 'adjust' },
    over('second', 'text', 'switch', 'light'),
    effect('crt', 'second', 'crt'),
    { id: 'name', type: 'preview', input: 'crt' },
    { id: 'export', type: 'export', input: 'crt' },
  ],
  'export',
)

const branch = (name: string, of: string): Node[] => [
  style(`${name}-style`, 'photo', of),
  effect(`${name}-grain`, `${name}-style`, 'grain'),
  effect(`${name}-bloom`, `${name}-grain`, 'bloom'),
  effect(`${name}-vignette`, `${name}-bloom`, 'vignette'),
  { id: `${name}-text`, type: 'text', input: `${name}-vignette`, text: { content: name } },
  { id: `${name}-preview`, type: 'preview', input: `${name}-vignette` },
]

/** Four branches merged two by two, with a style that reads the drawn picture of all of them. */
export const forty = graph(
  [
    photo,
    ...branch('a', 'ascii'),
    ...branch('b', 'halftone'),
    ...branch('c', 'dither'),
    ...branch('d', 'pixel'),
    { id: 'person', type: 'mask', source: 'person' },
    { id: 'dark', type: 'mask', source: 'dark' },
    over('ab', 'a-text', 'b-text', 'person'),
    over('cd', 'c-text', 'd-text', 'dark'),
    effect('ab-crt', 'ab', 'crt'),
    effect('cd-paper', 'cd', 'paper-texture'),
    over('all', 'ab-crt', 'cd-paper'),
    style('again', 'all', 'ascii'),
    effect('again-grain', 'again', 'grain'),
    { id: 'switch', type: 'switch', inputs: ['all', 'again-grain'], on: 1 },
    { id: 'compare', type: 'compare', inputs: ['a-text', 'switch'] },
    { id: 'seen', type: 'preview', input: 'switch' },
    { id: 'export', type: 'export', input: 'switch' },
    { id: 'adjust', type: 'adjust', input: 'photo' },
  ],
  'export',
)
