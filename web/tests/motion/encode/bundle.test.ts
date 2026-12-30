import { fileURLToPath } from 'node:url'
import { gzipSync } from 'node:zlib'
import { build, type Rolldown } from 'vite'
import { expect, it } from 'vitest'

it('loads the encoders only when a file is asked for, in at most 150 KB compressed', { timeout: 60_000 }, async () => {
  const entry = fileURLToPath(new URL('../../../src/motion/encode/index.ts', import.meta.url))
  const built = (await build({
    configFile: false,
    logLevel: 'silent',
    build: { write: false, rolldownOptions: { input: entry, preserveEntrySignatures: 'strict' } },
  })) as Rolldown.RolldownOutput
  const chunks = built.output.filter((file) => file.type === 'chunk')
  const byName = new Map(chunks.map((chunk) => [chunk.fileName, chunk]))

  // What comes with an import of the module: its chunk and everything that one imports up front.
  const upFront = new Set([chunks.find((chunk) => chunk.isEntry)!.fileName])
  for (const name of upFront) for (const imported of byName.get(name)!.imports) upFront.add(imported)
  const modules = [...upFront].flatMap((name) => byName.get(name)!.moduleIds)
  expect(modules.filter((id) => /node_modules\/(.*\/)?(mediabunny|gifenc)\//.test(id))).toEqual([])

  const size = chunks.reduce((total, chunk) => total + gzipSync(chunk.code).length, 0)
  console.log(`encoders: ${(size / 1000).toFixed(1)} KB compressed`)
  expect(size).toBeLessThanOrEqual(150_000)
})
