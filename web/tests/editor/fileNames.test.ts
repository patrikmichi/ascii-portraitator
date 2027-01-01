import { readdirSync } from 'node:fs'
import { join, parse } from 'node:path'
import { expect, it } from 'vitest'

// macOS and Windows do not tell names apart by case, so an import of Guides
// finds guides.ts there and the build fails, while it passes on Linux.
it('has no two modules whose names differ only in case', () => {
  const names = new Map<string, Set<string>>()
  for (const path of readdirSync(join(import.meta.dirname, '../../src'), { recursive: true, encoding: 'utf8' })) {
    const { dir, name, ext } = parse(path)
    if (ext !== '.ts' && ext !== '.tsx') continue
    const module = join(dir, name)
    const same = names.get(module.toLowerCase()) ?? new Set()
    names.set(module.toLowerCase(), same.add(module))
  }
  expect([...names.values()].filter((same) => same.size > 1).map((same) => [...same])).toEqual([])
})
