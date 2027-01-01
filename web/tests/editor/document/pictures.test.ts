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
  const damaged = { ...JSON.parse(await written.text()), pictures: { paper: 'data:text/plain;base64,AA==' } }
  await expect(readProject(new Blob([JSON.stringify(damaged)]), decode)).rejects.toThrow('damaged')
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
