import { describe, expect, it } from 'vitest'
import { styles } from '../../src/effects/styles'
import { createPainter, createRegistry, nth, parseRecipe, resample, zoneCoverage, type CellContext, type Params, type StyleEffect } from '../../src/engine'
import { createCellCache } from '../../src/engine/cellCache'
import { averaged } from '../../src/engine/sample'
import { createStore } from '../../src/engine/store'
import { portrait } from '../fixtures/portrait'

describe('kept samples', () => {
  const { image } = portrait(60, 75)

  it('are the averages, however often and in whatever order they are asked for', () => {
    // Room for a few of them only.
    const store = createStore(1000)
    for (const width of [3, 4, 5, 6, 7, 8, 9, 3, 9, 40]) {
      expect(averaged(store, image, width, 10).data).toEqual(resample(image, width, 10).data)
    }
  })

  it('find the value that sorting would put at a place', () => {
    const values = Array.from({ length: 501 }, (_, i) => (i * 7919) % 97)
    const sorted = [...values].sort((a, b) => a - b)
    for (const k of [0, 14, 250, 483, 500]) expect(nth(Float64Array.from(values), k)).toBe(sorted[k])
  })

  it('find it in an order that makes every middle pivot the smallest value left', () => {
    const length = 20_000
    const places = Array.from({ length }, (_, i) => i)
    const values = new Float64Array(length)
    for (let low = 0; low < length; low++) {
      const middle = (low + length - 1) >> 1
      values[places[middle]!] = low
      ;[places[low], places[middle]] = [places[middle]!, places[low]!]
    }
    for (const k of [0, 560, 10_000, 19_299, length - 1]) expect(nth(values.slice(), k)).toBe(k)
  })
})

describe('store', () => {
  const owner = {}

  it('drops what was used longest ago to stay within its budget', () => {
    const store = createStore(10)
    store.set(owner, 'a', 'A', 4)
    store.set(owner, 'b', 'B', 4)
    store.get(owner, 'a')
    store.set({}, 'c', 'C', 4)
    expect([store.get(owner, 'a'), store.get(owner, 'b')]).toEqual(['A', undefined])
  })

  it('does not keep what is over its budget, and drops nothing for it', () => {
    const store = createStore(10)
    store.set(owner, 'a', 'A', 10)
    store.set(owner, 'b', 'B', 11)
    expect([store.get(owner, 'a'), store.get(owner, 'b')]).toEqual(['A', undefined])
  })
})

describe('kept cells', () => {
  const { image } = portrait(120, 150)
  // Any fixed coverage will do in place of a font's, which needs a canvas to measure.
  const coverage = (characters: number) =>
    zoneCoverage({ width: 6, height: 9, data: Uint8Array.from({ length: 54 * characters }, (_, i) => (i * 151) % 256) })
  const colors = { mode: 'palette', background: '#2C0842', ink: '#F7FAFF' } as const

  it('are computed anew when the characters change that only their shapes are read of', () => {
    const style: StyleEffect = {
      kind: 'style',
      id: 'shaped',
      label: 'Shaped',
      params: [{ id: 'set', label: 'Set', type: 'text', default: '.', maxLength: 8 }],
      passes: [],
      grid: () => ({ columns: 1, rows: 1 }),
      characters: (params) => params.set as string,
      cells: ({ shapes }) => ({
        columns: 1,
        rows: 1,
        glyphs: [],
        index: Uint16Array.of(shapes().length),
        coverage: Uint8Array.of(255),
        colors: new Uint8Array(3),
        planes: 1,
      }),
    }
    const cached = createCellCache(createStore(1000))
    const cells = (set: string) => {
      const context: CellContext = {
        params: { set },
        columns: 1,
        rows: 1,
        seed: 1,
        painter: createPainter(colors, []),
        shapes: () => coverage(set.length),
        sample: () => image,
      }
      return cached(style, context, image, [])
    }
    expect(cells('.').index[0]).toBe(9)
    expect(cells('.#').index[0]).toBe(18)
  })

  it('keep a grid for each layer of one style, so that neither takes the place of the other', () => {
    const style = styles.find(({ id }) => id === 'ascii')!
    let made = 0
    const counted: StyleEffect = { ...style, cells: (context) => (made++, style.cells(context)) }
    const { params } = parseRecipe({ version: 1, style: { id: 'ascii', params: { columns: 24 } } }, createRegistry([style])).style
    const cached = createCellCache(createStore(1_000_000))
    const image = portrait(60, 75).image
    const context = (seed: number): CellContext => ({
      params,
      ...style.grid(params, 1.25),
      seed,
      painter: createPainter(colors, []),
      shapes: () => coverage([...style.characters!(params)!].length),
      sample: (columns, rows) => resample(image, columns, rows),
    })
    for (const layer of [0, 1, 0, 1]) cached(counted, context(layer + 1), image, [], layer)
    expect(made).toBe(2)
  })

  it.each(styles)('are those of the current settings: $id', (style) => {
    const store = createStore(1_000_000)
    const cached = createCellCache(store)
    const defaults: Params = {
      ...parseRecipe({ version: 1, style: { id: style.id } }, createRegistry([style])).style.params,
      columns: 24,
    }
    const context = (params: Params): CellContext => ({
      params,
      ...style.grid(params, 1.25),
      seed: 1,
      painter: createPainter(colors, []),
      shapes: () => coverage([...(style.characters?.(params) ?? '')].length),
      sample: (columns, rows, smooth) => averaged(store, image, columns, rows, smooth),
    })
    const changed = style.params.map((param): Params => {
      const value =
        param.type === 'number'
          ? param.id === 'columns'
            ? 25
            : param.default === param.max ? param.min : param.max
          : param.type === 'boolean'
            ? !param.default
            : param.type === 'choice'
              ? param.options.at(-1)!.value
              : param.type === 'text'
                ? '.:#'
                : '#808080'
      return { ...defaults, [param.id]: value }
    })
    for (const params of [defaults, ...changed, defaults]) {
      const kept = cached(style, context(params), image, [])
      expect(kept).toEqual(style.cells(context(params)))
    }
  })
})
