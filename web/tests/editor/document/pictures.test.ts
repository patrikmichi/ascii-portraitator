/** The user's pictures in project files and share links, and which of them are let go. */
import { expect, test } from 'vitest'
import { parsePicturable, recipeOf } from '../../../src/effects'
import { picturesOf } from '../../../src/editor/document/pictures'
import { readProject, writeProject, type Decode } from '../../../src/editor/project/file'
import { readLink, shareLink } from '../../../src/editor/project/share'
import type { Graph } from '../../../src/engine'
import { withCanvas } from '../../../src/editor/document/state'
import { savedNodes } from '../../../src/editor/document/saved'
import { initialDoc } from '../../../src/editor/catalog'

const textured = parsePicturable({
  version: 3,
  nodes: [
    { id: 'photo', type: 'photo' },
    { id: 's', type: 'style', input: 'photo', style: { id: 'ascii' } },
    { id: 'i', type: 'image', picture: 'paper', fit: 'cover', x: 0.5, y: 0.5, size: 1 },
    { id: 'm', type: 'merge', inputs: [{ from: 's' }, { from: 'i', blend: 'multiply' }] },
  ],
  output: 'm',
}) as Graph
const doc = withCanvas(initialDoc, { graph: textured, positions: {}, chosen: 's' }, {})

const image = { width: 2, height: 2, data: new Uint8ClampedArray(16).fill(255) }
const decode: Decode = async () => image

test('a project holds the pictures that its image nodes name', async () => {
  const project = { name: 'me', mask: undefined, cutout: false, frame: undefined, recipe: doc.recipe, ...savedNodes(doc), pictures: { paper: image } }
  const written = await writeProject(image, project)
  const opened = await readProject(written, decode)
  expect(opened.pictures).toEqual({ paper: image })
  expect(opened.canvas).toEqual(doc.canvas)
})

test('a picture that cannot be read costs the project only itself', async () => {
  const project = { name: 'me', mask: undefined, cutout: false, frame: undefined, recipe: doc.recipe, ...savedNodes(doc), pictures: { paper: image } }
  const written = JSON.parse(await (await writeProject(image, project)).text())
  const holding = (paper: string) => readProject(new Blob([JSON.stringify({ ...written, pictures: { paper } })]), decode)

  // Not a picture at all: left out, and its node says that it is not here.
  const without = await holding('data:text/plain;base64,AA==')
  expect([without.canvas, without.pictures]).toEqual([doc.canvas, {}])
  // One that states no size, or too large a one, is kept as its file and none of it is decoded.
  const wide = Buffer.alloc(33)
  wide.write('\x89PNG\r\n\x1a\n', 'latin1')
  wide.write('IHDR', 12, 'latin1')
  wide.writeUInt32BE(30_000, 16)
  wide.writeUInt32BE(30_000, 20)
  for (const bytes of [Buffer.from('no picture'), wide]) {
    const opened = await holding(`data:image/png;base64,${bytes.toString('base64')}`)
    const paper = opened.pictures!.paper as { file: Blob }
    expect(Buffer.from(await paper.file.arrayBuffer())).toEqual(bytes)
  }
})

test('a link leaves the picture out, and what it opens draws the rest', () => {
  const link = shareLink(textured, { origin: 'https://example.test', hostname: 'example.test', pathname: '/' })!
  const read = readLink(new URL(link).hash) as Graph
  expect(read.nodes.find((node) => node.type === 'image')).not.toHaveProperty('picture')
  expect(() => recipeOf(read)).not.toThrow()
})

test('a picture is let go once no document draws it', () => {
  const held = { paper: image, gone: image }
  expect(picturesOf([initialDoc, doc], held)).toEqual({ paper: image })
  expect(picturesOf([initialDoc], held)).toEqual({})
  expect(picturesOf([doc], { paper: image })).toEqual({ paper: image })
})
