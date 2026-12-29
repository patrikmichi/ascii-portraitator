import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import * as ort from 'onnxruntime-web/wasm'
import { describe, expect, it } from 'vitest'
import { turnedPhoto } from '../../src/engine'
import { findFaces, inputSize, merge, type Model } from '../../src/portrait/blazeface'
import { faceModel } from '../../src/portrait/detect'
import type { Face } from '../../src/portrait/types'

const read = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url))
const file = () => read('src/portrait/blaze-face-short-587fa34c.onnx')

function face(x: number, y: number, side: number, score: number): Face {
  const eyes = [
    { x: x + 0.3 * side, y: y + 0.3 * side },
    { x: x + 0.7 * side, y: y + 0.3 * side },
  ] as const
  return { box: { x, y, width: side, height: side }, eyes, mouth: { x: x + 0.5 * side, y: y + 0.75 * side }, score }
}

const gray = (width: number, height: number) => ({
  width,
  height,
  data: new Uint8ClampedArray(width * height * 4).fill(128),
})

describe('the face model file', () => {
  it('is the pinned one, listed with its license', () => {
    const sha256 = createHash('sha256').update(file()).digest('hex')
    expect(file().byteLength).toBe(faceModel.size)
    expect(sha256).toBe(faceModel.sha256)
    const list = read('public/models/LICENSES.md').toString()
    expect(list).toContain(sha256)
    expect(list).toContain('](blazeface-LICENSE.txt)')
    expect(read('public/models/blazeface-LICENSE.txt').toString()).toContain('Apache License')
  })
})

describe('boxes over the same place', () => {
  it('become one face, nearer to the surer box, and others stay apart', () => {
    const merged = merge([face(10, 10, 100, 0.9), face(20, 10, 100, 0.6), face(400, 10, 50, 0.8)])
    expect(merged.map((each) => each.score)).toEqual([0.9, 0.8])
    expect(merged[0]!.box.x).toBeCloseTo(14, 5)
    expect(merged[0]!.eyes[0].x).toBeCloseTo(44, 5)
  })

  it.each([
    ['no size', 0],
    ['a size below nothing', -20],
    ['a size that is not a number', NaN],
  ])('end with a box of %s', (_, side) => {
    expect(merge([face(10, 10, side, 0.9), face(400, 10, 50, 0.8)])).toHaveLength(2)
  })

  it('count a part of a face as that face', () => {
    expect(merge([face(0, 0, 200, 0.9), face(50, 50, 80, 0.7)])).toHaveLength(1)
  })
})

describe('finding faces', () => {
  it('drops what a closer look is not sure of', async () => {
    // Every input gets one weak box in its middle.
    const unsure: Model = async () => {
      const regressors = new Float32Array(896 * 16)
      const classificators = new Float32Array(896).fill(-20)
      classificators[272] = 0.5
      regressors.set([0, 0, inputSize / 2, inputSize / 2], 272 * 16)
      return { regressors, classificators }
    }
    expect(await findFaces(unsure, gray(300, 200))).toEqual([])
  })

  it.each([0, -40, NaN, Infinity])('drops a box %s wide', async (width) => {
    const broken: Model = async () => {
      const regressors = new Float32Array(896 * 16)
      regressors.set([0, 0, width, 40], 272 * 16)
      const classificators = new Float32Array(896).fill(-20)
      classificators[272] = 5
      return { regressors, classificators }
    }
    expect(await findFaces(broken, gray(300, 200))).toEqual([])
  })

  it.each([
    [300, 200, 18],
    [8192, 256, 100],
    [100, 8192, 100],
  ])('looks at a %i by %i photo no more than needed', async (width, height, most) => {
    let looks = 0
    const nothing: Model = async () => {
      looks++
      return { regressors: new Float32Array(896 * 16), classificators: new Float32Array(896).fill(-20) }
    }
    await findFaces(nothing, gray(width, height))
    expect(looks).toBeLessThanOrEqual(most)
  })

  it.each([90, 180, 270] as const)('shows the model a photo turned by %i as a turned copy of it would look', async (quarter) => {
    const image = gray(301, 202)
    for (let i = 0; i < image.data.length; i += 4) image.data.set([(i / 4) % 251, (i / 1204) % 241, (i / 28) % 199, 255], i)
    const shown = async (photo: typeof image, turned?: typeof quarter) => {
      const inputs: Float32Array[] = []
      const nothing: Model = async (input) => {
        inputs.push(input.slice())
        return { regressors: new Float32Array(896 * 16), classificators: new Float32Array(896).fill(-20) }
      }
      await findFaces(nothing, photo, turned)
      return inputs
    }
    const [tiles, copied] = [await shown(image, quarter), await shown(turnedPhoto({ image, turn: { rotate: quarter } }).image as typeof image)]
    expect(tiles).toHaveLength(copied.length)
    // A level apart at most, where an average falls halfway.
    const apart = tiles.map((tile, i) => tile.reduce((most, value, j) => Math.max(most, Math.abs(value - copied[i]![j]!)), 0))
    expect(Math.max(...apart)).toBeLessThan(1.5 / 127.5)
  })

  it('finds none in a picture without one', async () => {
    ort.env.wasm.numThreads = 1
    const session = await ort.InferenceSession.create(new Uint8Array(file()))
    const model: Model = async (input) => {
      const outputs = await session.run({ input: new ort.Tensor('float32', input, [1, inputSize, inputSize, 3]) })
      return {
        regressors: outputs.regressors!.data as Float32Array,
        classificators: outputs.classificators!.data as Float32Array,
      }
    }
    const stripes = gray(600, 400)
    for (let i = 0; i < stripes.data.length; i += 4) {
      stripes.data.fill((i / 4) % 37 < 18 ? 40 : 220, i, i + 3)
      stripes.data[i + 3] = 255
    }
    expect(await findFaces(model, stripes)).toEqual([])
  })
})
