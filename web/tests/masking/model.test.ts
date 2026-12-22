import { readFile } from 'node:fs/promises'
import { expect, it } from 'vitest'
import { modnetFile } from '../../src/masking/models'
import { sha256 } from '../../src/masking/store'

it('the built-in model served by the app is the expected one', async () => {
  const bytes = new Uint8Array(await readFile(new URL(`../../public${modnetFile.url}`, import.meta.url)))
  expect(bytes.length).toBe(modnetFile.size)
  expect(await sha256(bytes)).toBe(modnetFile.sha256)
})
