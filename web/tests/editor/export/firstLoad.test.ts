import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build, type Rolldown } from 'vite'
import { expect, it } from 'vitest'

const root = fileURLToPath(new URL('../../..', import.meta.url))
const outDir = fileURLToPath(new URL('../../../node_modules/.cache/first-load-build', import.meta.url))
const encoders = /node_modules\/(.*\/)?(mediabunny|gifenc)\//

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

  expect(await readFile(join(outDir, 'THIRD-PARTY.md'), 'utf8')).toBe(await readFile(join(root, 'THIRD-PARTY.md'), 'utf8'))
})
