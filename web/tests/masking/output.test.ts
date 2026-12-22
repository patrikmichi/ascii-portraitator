import { describe, expect, it } from 'vitest'
import { readMask } from '../../src/masking/output'

const tensor = (dims: number[], values: number[]) => ({ dims, type: 'float32', data: new Float32Array(values) })

describe('a model output', () => {
  it.each([[[1, 1, 2, 3]], [[1, 2, 3]], [[2, 3]], [[1, 2, 3, 1]]])('of shape %o is a mask', (dims) => {
    const mask = readMask(tensor(dims, [0, 1, 0, 1, 0, 1]))
    expect(mask).toEqual({ width: 3, height: 2, data: new Uint8Array([0, 255, 0, 255, 0, 255]) })
  })

  it.each([[[1, 3, 2, 1, 1]], [[1, 2, 3, 3]], [[2, 1, 2, 3]], [[6]]])('of shape %o is not', (dims) => {
    expect(readMask(tensor(dims, [0, 0, 0, 0, 0, 0]))).toBeUndefined()
  })
})
