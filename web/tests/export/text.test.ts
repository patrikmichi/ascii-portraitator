import { describe, expect, it } from 'vitest'
import { createCellGrid, setCell } from '../../src/engine'
import { buildSvg, isTextStyle, postNotice, textStyles, toText } from '../../src/export'

const lines = (text: string) => text.split('\n').slice(0, -1).map((line) => [...line])

describe('text', () => {
  it.each([
    ['ascii', 1, 1],
    ['edge-ascii', 1, 1],
    ['full-block', 1, 1],
    ['half-block', 1, 2],
    ['braille', 2, 4],
    ['word-fill', 1, 1],
    ['falling-code', 1, 1],
    ['typewriter', 1, 1],
  ] as const)('%s keeps the grid: %i by %i cells a character', (style, wide, high) => {
    const grid = createCellGrid(6, 8, [' ', '@'])
    setCell(grid, 0, 1, 255)
    const text = lines(toText(grid, style))
    expect(text).toHaveLength(8 / high)
    for (const line of text) expect(line).toHaveLength(6 / wide)
  })

  it('has no text for letters typed over one another', () => {
    expect(isTextStyle('typewriter', { strikes: 1 })).toBe(true)
    expect(isTextStyle('typewriter', { strikes: 2 })).toBe(false)
    // Left out, the strikes are the usual three.
    expect(isTextStyle('typewriter', {})).toBe(false)
    expect(() => toText(createCellGrid(2, 2, [' ', 'x'], 2), 'typewriter')).toThrow('no text form')
  })

  it('draws word fill letters heavier by their tone, whatever their color', () => {
    const grid = createCellGrid(2, 1, [' ', 'a'], 2)
    // Strong tone painted dark, then weak tone painted light.
    setCell(grid, 0, 1, 255, [0, 0, 0], [255, 0, 0])
    setCell(grid, 1, 1, 255, [255, 255, 255], [40, 0, 0])
    const svg = buildSvg({
      cells: grid,
      style: 'word-fill',
      params: { weight: 1 },
      width: 20,
      height: 20,
      tones: { '░': 0.25, '▒': 0.5, '▓': 0.75 },
      fontData: '',
    })
    expect(svg.match(/fill="#000000"/g)).toHaveLength(3)
    expect(svg.match(/fill="#ffffff"/g)).toHaveLength(1)
  })

  it('writes the characters of the cells, and blanks for empty ones', () => {
    const grid = createCellGrid(3, 2, [' ', '.', '@'])
    setCell(grid, 0, 2, 255)
    setCell(grid, 4, 1, 40)
    // A glyph index without coverage is not drawn.
    grid.index[5] = 2
    expect(toText(grid, 'ascii')).toBe('@  \n . \n')
  })

  it('shades full blocks by tone', () => {
    const grid = createCellGrid(5, 1)
    ;[0, 64, 128, 191, 255].forEach((value, i) => setCell(grid, i, value, 255))
    expect(toText(grid, 'full-block')).toBe(' ░▒▓█\n')
  })

  it('puts two cells into a half block', () => {
    const grid = createCellGrid(4, 2)
    ;[255, 255, 0, 0].forEach((value, i) => setCell(grid, i, value, 255))
    ;[255, 0, 255, 0].forEach((value, i) => setCell(grid, 4 + i, value, 255))
    expect(toText(grid, 'half-block')).toBe('█▀▄ \n')
  })

  it('puts eight dots into a braille character', () => {
    const grid = createCellGrid(4, 4)
    setCell(grid, 0, 255, 255)
    setCell(grid, 13, 255, 255)
    for (let row = 0; row < 4; row++) for (const column of [2, 3]) setCell(grid, row * 4 + column, 255, 255)
    expect(toText(grid, 'braille')).toBe('⢁⣿\n')
  })
})

describe('svg', () => {
  const grid = createCellGrid(2, 1, [' ', '<'])
  setCell(grid, 1, 1, 255, [255, 0, 16])
  const input = { cells: grid, params: { gap: 0, dot: 0.3 }, width: 20, height: 15, tones: { '░': 0.18, '▒': 0.54, '▓': 0.82 }, fontData: 'AAAA' }

  it('holds a text element per mark, the font and the note on post effects', () => {
    const svg = buildSvg({ ...input, style: 'ascii', background: '#2C0842' })
    expect(svg).toContain('<text x="15" y="11.85" fill="#ff0010">&lt;</text>')
    expect(svg.match(/<text /g)).toHaveLength(1)
    expect(svg).toContain('data:font/ttf;base64,AAAA')
    expect(svg).toContain(postNotice)
    expect(svg).toContain('<rect width="20" height="15" fill="#2C0842"/>')
  })

  it('ends characters at their row, and leaves shapes made to fit alone', () => {
    const tall = createCellGrid(1, 3, [' ', '|'])
    setCell(tall, 0, 1, 255)
    setCell(tall, 2, 1, 255)
    const svg = buildSvg({ ...input, cells: tall, style: 'ascii', width: 10, height: 45 })
    expect(svg).toContain('<clipPath id="row2"><path d="M0 30H10V45H0z"/></clipPath>')
    expect(svg.match(/<g clip-path="url\(#row\d\)">/g)).toEqual(['<g clip-path="url(#row0)">', '<g clip-path="url(#row2)">'])
    expect(buildSvg({ ...input, cells: tall, style: 'full-block', width: 10, height: 45 })).not.toContain('clip-path')
  })

  it('fills the cells of shades with even tones, solid ones without seams', () => {
    const grid = createCellGrid(1, 2, [' ', '▒', '█'])
    setCell(grid, 0, 1, 255)
    setCell(grid, 1, 2, 255)
    const svg = buildSvg({ ...input, cells: grid, style: 'ascii', width: 10, height: 31 })
    const marks = svg.match(/<text [^>]*>.<\/text>/gu)!
    expect(marks).toHaveLength(2)
    expect(marks[0]).toContain('fill-opacity="0.54"')
    expect(marks[1]).not.toContain('fill-opacity')
    // They are laid out at their own size, not at that of the characters around them.
    for (const mark of marks) expect(mark).toContain('font-size="100" text-anchor="start"')
    // Font units of the block glyph to the height it gets: the cell, and a little beyond for the solid one.
    const heights = marks.map((mark) => (Number(/matrix\(\S+ 0 0 (\S+)/.exec(mark)![1]) * 2433 * 100) / 2048)
    expect(heights[0]).toBeCloseTo(15.5, 0)
    expect(heights[1]! - heights[0]!).toBeCloseTo(0.7, 0)
  })

  it('has no background when it is transparent', () => {
    expect(buildSvg({ ...input, style: 'ascii', mask: 'data:,' })).not.toContain('<rect')
  })

  it('fades and mixes the marks and the photo only when told to', () => {
    const photo = { href: 'data:,', blur: 0, bleed: [0, 0] } as const
    const base = { ...input, style: 'ascii', background: '#2C0842', photo } as const
    expect(buildSvg({ ...base, opacity: 1, blend: 'normal', photo: { ...photo, opacity: 1 } })).toBe(buildSvg(base))
    const svg = buildSvg({ ...base, opacity: 0.5, blend: 'soft-light', photo: { ...photo, opacity: 0.25 } })
    expect(svg).toMatch(/<g font-size="[\d.]+" text-anchor="middle" opacity="0.5" style="mix-blend-mode:soft-light">/)
    expect(svg).toMatch(/<image href="data:,"[^>]* opacity="0.25"\/>/)
    expect(svg.match(/opacity=/g)).toHaveLength(2)
  })

  it.each(textStyles)('writes %s with text elements', (style) => {
    expect(buildSvg({ ...input, style })).toContain('<text ')
  })
})
