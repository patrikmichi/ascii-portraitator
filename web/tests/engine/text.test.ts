import { readFile } from 'node:fs/promises'
import { describe, expect, it } from 'vitest'
import { readLink, shareLink } from '../../src/editor/project/share'
import { parseRecipe as parseShipped } from '../../src/effects'
import {
  createRegistry,
  layoutText,
  longestText,
  maxLayers,
  maxTexts,
  missingLetters,
  mostLines,
  parseRecipe,
  parseTextFont,
  RecipeError,
  textFontById,
  textFonts,
  textName,
  type Text,
  type TextFontId,
  type TextWeight,
} from '../../src/engine'
import { testEffects } from '../fixtures/effects'

const registry = createRegistry(testEffects)
const base = { version: 1, style: { id: 'tone' } }

const textsOf = (...texts: object[]) => parseRecipe({ ...base, texts }, registry).texts!
const textOf = (changes: object = {}) => textsOf(changes)[0]!

async function fontOf(id: TextFontId, weight: TextWeight = 400) {
  const bytes = await readFile(new URL(`../../public/${textFontById(id).files[weight]}`, import.meta.url))
  return parseTextFont(new Uint8Array(bytes).buffer)
}

const picture = { width: 800, height: 1000 }

describe('texts in a recipe', () => {
  it('are refused, by their letters, in a script that joins letters or runs right to left', async () => {
    const font = await fontOf('dejavu', 700)
    for (const [content, letter] of [['سلام', 'س'], ['שלום', 'ש'], ['नमस्ते', 'न'], ['abc \u202Edef', '\u202E']]) {
      expect(missingLetters(content!, font)).toContain(letter)
      expect(() => textOf({ content, font: 'dejavu' })).toThrow(/join letters or run right to left/)
    }
    expect(() => textOf({ content: 'سلام', hidden: true })).toThrow(RecipeError)
    expect(missingLetters('Žluťoučký kůň, Ελλάδα, Київ', font)).toEqual([])
  })

  it('say of a text in the photo that the effects apply to it, as they always do', () => {
    expect(textOf({ into: true, effects: false })).toMatchObject({ into: true, effects: true })
    expect(textOf({ into: true }).effects).toBe(true)
    expect(textOf({}).effects).toBe(false)
  })

  it('are filled in, and left out when there is none', () => {
    expect(parseRecipe({ ...base, texts: [] }, registry)).not.toHaveProperty('texts')
    expect(textOf()).toEqual({
      content: '',
      font: 'inter',
      weight: 700,
      size: 0.1,
      lineHeight: 1.2,
      letterSpacing: 0,
      align: 'center',
      x: 0.5,
      y: 0.5,
      rotation: 0,
      color: '#FFFFFF',
      opacity: 1,
      blend: 'normal',
      into: false,
      effects: false,
    })
    expect(textOf({ font: 'bebas' }).weight).toBe(400)
    expect(textOf({ outline: {} }).outline).toEqual({ width: 0.04, color: '#000000' })
    const written = textOf({ content: 'e\u030C\r\nx', hidden: true })
    expect(written.content).toBe('ě\nx')
    expect(written.hidden).toBe(true)
  })

  it('are refused by their first words', () => {
    const refused = (changes: object) => () => textsOf({ content: 'Příliš žluťoučký kůň úpěl ďábelské ódy', ...changes })
    expect(refused({ size: 2 })).toThrow('text "Příliš žluťoučký kůň úpě…".size: must be a number from 0.01 to 1')
    expect(refused({ font: 'bebas', weight: 700 })).toThrow('must be one of 400 for bebas')
    for (const changes of [{ x: 3 }, { align: 'justify' }, { color: 'sand' }, { glow: 1 }]) {
      expect(refused(changes)).toThrow(RecipeError)
    }
    expect(() => textsOf({ content: 'a'.repeat(longestText + 1) })).toThrow(`at most ${longestText} characters`)
    expect(() => textsOf({ content: 'a\n'.repeat(mostLines) })).toThrow(`at most ${mostLines} lines`)
    expect(() => textsOf({ content: 'a\tb' })).toThrow('control characters')
    expect(() => textsOf({}, {}, {}, {}, {})).toThrow(`at most ${maxTexts} texts`)
    expect(textName('  one\ntwo ')).toBe('"one two"')
  })

  it('keep a share link short of its limit at their longest', () => {
    const style = { style: { id: 'ascii' }, color: { background: '#102040', ink: '#FFD84D' } }
    // Three bytes a character, the most of the letters the fonts hold.
    const content = '„'.repeat(longestText)
    const recipe = parseShipped({
      version: 1,
      ...style,
      layers: Array(maxLayers).fill(style),
      texts: Array(maxTexts).fill({ content, outline: {} }),
    })
    const link = shareLink(recipe, new URL('https://example.com/studio/'), 'https://example.com/studio/')
    expect(link!.length).toBeLessThan(12_000)
    expect(readLink(new URL(link!).hash)).toBeDefined()
  })
})

describe('the letters a font lacks', () => {
  it('are none for Czech and Slovak in every font', async () => {
    const content = 'ÁÄČĎÉĚÍĹĽŇÓÔŔŘŠŤÚŮÝŽ áäčďéěíĺľňóôŕřšťúůýž „“‚‘€'
    for (const { id, files } of textFonts) {
      for (const weight of Object.keys(files)) {
        expect(missingLetters(content, await fontOf(id, Number(weight) as TextWeight)), `${id} ${weight}`).toEqual([])
      }
    }
  })

  it('are named once each, with a combining mark that no letter is composed with', async () => {
    const font = await fontOf('inter')
    expect(missingLetters('漢 a漢\nq\u030C', font)).toEqual(['漢', 'q\u030C'])
    // Composed by NFC.
    expect(missingLetters('r\u030C', font)).toEqual([])
  })
})

describe('the layout of a text', () => {
  const written = { content: 'AVA\nsecond line', size: 0.1 }
  const laid = async (changes: object = {}, size = picture, font: TextFontId = 'inter') =>
    layoutText({ ...textOf({ ...written, ...changes }), font } as Text, size, await fontOf(font, 700))

  it('centres the box on its position, sized by the shorter side', async () => {
    const { box, path } = await laid({ x: 0.25, y: 0.75 })
    expect([box.x, box.y]).toEqual([200, 750])
    expect(box.height).toBeCloseTo(2 * 1.2 * 80)
    expect(box.width).toBeGreaterThan(200)
    expect(box.corners[0]).toEqual([200 - box.width / 2, 750 - box.height / 2])
    expect(path.startsWith('M')).toBe(true)
  })

  it('is the same at every size', async () => {
    const small = (await laid()).box
    const large = (await laid({}, { width: 3200, height: 4000 })).box
    expect(large.width).toBeCloseTo(4 * small.width, 6)
    expect(large.height).toBeCloseTo(4 * small.height, 6)
  })

  it('holds every letter in the box, also where the pen runs backward', async () => {
    const font = await fontOf('caveat')
    const content = `${"'".repeat(50)}Hello`
    for (const align of ['left', 'center', 'right'] as const) {
      const text = textOf({ content, font: 'caveat', weight: 400, letterSpacing: -0.2, align })
      const { box, path } = layoutText(text, picture, font)
      const points = path.match(/-?[\d.]+/g)!.map(Number)
      const across = points.filter((_, i) => i % 2 === 0).map(Math.abs)
      const down = points.filter((_, i) => i % 2 === 1).map(Math.abs)
      expect(Math.max(...across)).toBeLessThanOrEqual(box.width / 2 + 0.01)
      expect(Math.max(...down)).toBeLessThanOrEqual(box.height / 2 + 0.01)
    }
  })

  it('turns the corners clockwise about the centre', async () => {
    const straight = (await laid()).box
    const turned = (await laid({ rotation: 90 })).box
    const [x, y] = turned.corners[0]!
    expect(x).toBeCloseTo(straight.x + straight.height / 2)
    expect(y).toBeCloseTo(straight.y - straight.width / 2)
  })

  it('aligns the lines within the widest and spaces them and their letters', async () => {
    const left = await laid({ align: 'left' })
    const right = await laid({ align: 'right' })
    expect(left.box).toEqual(right.box)
    expect(left.path).not.toBe(right.path)
    const spaced = await laid({ content: 'abcd', letterSpacing: 0.5 })
    const close = await laid({ content: 'abcd' })
    expect(spaced.box.width - close.box.width).toBeCloseTo(3 * 0.5 * 80)
    expect((await laid({ lineHeight: 2 })).box.height).toBeCloseTo(2 * 2 * 80)
  })

  it('keeps a text that is outside the picture, and draws nothing for an empty one', async () => {
    const outside = await laid({ x: -1, y: 2 })
    expect([outside.box.x, outside.box.y]).toEqual([-800, 2000])
    const empty = await laid({ content: '' })
    expect(empty.path).toBe('')
    expect([empty.box.width, empty.box.height]).toEqual([0, 96])
  })

  it('gives the outline its width in pixels', async () => {
    expect((await laid()).outline).toBe(0)
    expect((await laid({ outline: { width: 0.1 } })).outline).toBeCloseTo(8)
  })
})
