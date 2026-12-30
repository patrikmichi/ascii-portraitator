import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build, type Rolldown } from 'vite'
import { expect, it } from 'vitest'

const root = fileURLToPath(new URL('../../..', import.meta.url))
const outDir = fileURLToPath(new URL('../../../node_modules/.cache/first-load-build', import.meta.url))
const encoders = /node_modules\/(.*\/)?(mediabunny|gifenc)\//

/** What writes a file: the encoders and the muxers. */
const writers = /src\/motion\/encode\/(video|gif)\.ts|mediabunny\/.*\/(media-source|output|output-format|muxer|isobmff\/isobmff-muxer|matroska\/matroska-muxer)\.js|node_modules\/(.*\/)?gifenc\//

it('serves the notices, and loads no encoder with the first page', { timeout: 180_000 }, async () => {
  const built = (await build({ root, logLevel: 'silent', build: { outDir, emptyOutDir: true } })) as Rolldown.RolldownOutput
  const chunks = new Map(built.output.filter((file) => file.type === 'chunk').map((chunk) => [chunk.fileName, chunk]))

  // What the page names, and everything that imports up front.
  const page = await readFile(join(outDir, 'index.html'), 'utf8')
  const first = new Set([...page.matchAll(/(?:src|href)="\/?(assets\/[^"]+\.js)"/g)].map((found) => found[1]!))
  expect(first.size).toBeGreaterThan(0)
  for (const name of first) for (const imported of chunks.get(name)!.imports) first.add(imported)
  expect([...first].flatMap((name) => chunks.get(name)!.moduleIds.filter((id) => encoders.test(id)))).toEqual([])
  // They are in the build, so their absence above says something.
  expect([...chunks.values()].some((chunk) => chunk.moduleIds.some((id) => encoders.test(id)))).toBe(true)

  // Asking what can be encoded, which the export dialog does, loads nothing that encodes.
  const asked = [...chunks.values()].filter((chunk) => chunk.moduleIds.some((id) => id.endsWith('src/motion/encode/support.ts')))
  expect(asked).toHaveLength(1)
  const loaded = new Set([asked[0]!.fileName])
  for (const name of loaded) for (const imported of chunks.get(name)!.imports) loaded.add(imported)
  expect([...loaded].flatMap((name) => chunks.get(name)!.moduleIds.filter((id) => writers.test(id)))).toEqual([])
  expect([...chunks.values()].some((chunk) => chunk.moduleIds.some((id) => /mediabunny\/.*\/media-source\.js/.test(id)))).toBe(true)
  expect([...chunks.values()].some((chunk) => chunk.moduleIds.some((id) => /mediabunny\/.*-muxer\.js/.test(id)))).toBe(true)

  expect(await readFile(join(outDir, 'THIRD-PARTY.md'), 'utf8')).toBe(await readFile(join(root, 'THIRD-PARTY.md'), 'utf8'))
})
