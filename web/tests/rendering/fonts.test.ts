import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { fonts } from '../../src/engine'
import { fontCoverage } from '../../src/engine/font'
import { styles } from '../../src/effects/styles'

const read = (path: string) => readFileSync(new URL(`../../public/${path}`, import.meta.url))

/** Every character the character styles can draw with their own sets. */
const drawn = new Set(
  styles.flatMap((style) => {
    const choices = style.params.flatMap((param) => (param.type === 'choice' ? [param] : []))
    const defaults = Object.fromEntries(style.params.map((param) => [param.id, param.default]))
    const variants = [defaults, ...choices.flatMap((param) => param.options.map(({ value }) => ({ ...defaults, [param.id]: value })))]
    return variants.flatMap((params) => [...(style.characters?.(params) ?? '')])
  }),
)

describe.each(fonts)('$label', ({ file }) => {
  it('has every character of the built-in sets', () => {
    const has = fontCoverage(new Uint8Array(read(file)).buffer)
    expect([...drawn].filter((character) => !has(character.codePointAt(0)!))).toEqual([])
  })

  it('is listed with its license', () => {
    const list = read('fonts/LICENSES.md').toString()
    const name = file.replace('fonts/', '')
    expect(list).toContain(`| \`${name}\``)
    if (name !== 'DejaVuSansMono-Bold.ttf') expect(list).toContain(createHash('sha256').update(read(file)).digest('hex'))
    expect(read(`fonts/${name.replace(/-(Bold|Regular)\..tf$/, '')}-LICENSE.txt`).length).toBeGreaterThan(1000)
  })
})
