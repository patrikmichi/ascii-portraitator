import { describe, expect, it } from 'vitest'
import { readMask } from '../../src/masking/output'

const tensor = (dims: number[], values: number[]) => ({ dims, type: 'float32', data: new Float32Array(values) })

describe('a model output', () => {
  const row = (values: number[], output?: 'opacity' | 'logits') => [
    ...readMask(tensor([1, values.length], values), output)!.data,
  ]

  it('is opacity when the model says so, whatever its values', () => {
    expect(row([-9, 0, 0.5, 9], 'opacity')).toEqual([0, 0, 128, 255])
  })

  it('is told by its values when the model says nothing', () => {
    expect(row([0, 0.5, 1])).toEqual([0, 128, 255])
    expect(row([-9, 0, 9])).toEqual([0, 128, 255])
  })

  it('stays opacity when sharp edges overshoot a little', () => {
    expect(row([-0.2, 0, 0.5, 1.2])).toEqual([0, 0, 128, 255])
  })

  it('of a model with logits goes through a sigmoid, also when it lies within 0 and 1', () => {
    expect(row([-9, 0, 1], 'logits')).toEqual([0, 128, 186])
  })

  it.each([[[1, 1, 2, 3]], [[1, 2, 3]], [[2, 3]], [[1, 2, 3, 1]]])('of shape %o is a mask', (dims) => {
    const mask = readMask(tensor(dims, [0, 1, 0, 1, 0, 1]))
    expect(mask).toEqual({ width: 3, height: 2, data: new Uint8Array([0, 255, 0, 255, 0, 255]) })
  })

  it.each([[[1, 3, 2, 1, 1]], [[1, 2, 3, 3]], [[2, 1, 2, 3]], [[6]]])('of shape %o is not', (dims) => {
    expect(readMask(tensor(dims, [0, 0, 0, 0, 0, 0]))).toBeUndefined()
  })
})
