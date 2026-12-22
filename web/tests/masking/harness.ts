import * as masking from '../../src/masking'
import { decodeImage } from '../../src/masking/providers'
import { loadModelFile, sha256 } from '../../src/masking/store'
import { brightnessModel, identityModel } from './onnx'
import referenceUrl from './portrait-mask.png?url'
import portraitUrl from './portrait.jpg?url'

/** A white square in the middle of black. */
function square(side = 64): ImageData {
  const image = new ImageData(side, side)
  for (let y = 0; y < side; y++) {
    for (let x = 0; x < side; x++) {
      const inside = x >= side / 4 && x < (side * 3) / 4 && y >= side / 4 && y < (side * 3) / 4
      image.data.set(inside ? [255, 255, 255, 255] : [0, 0, 0, 255], (y * side + x) * 4)
    }
  }
  return image
}

const at = (mask: masking.Mask, x: number, y: number) => mask.data[y * mask.width + x]!

const load = async (url: string) => decodeImage(await (await fetch(url)).blob())
const portrait = () => load(portraitUrl)

/** How far a mask of the portrait is from the stored one, on average and in clearly differing pixels. */
async function compare({ data }: masking.Mask) {
  const reference = await load(referenceUrl)
  let sum = 0
  let far = 0
  for (let i = 0; i < data.length; i++) {
    const difference = Math.abs(data[i]! - reference.data[i * 4]!)
    sum += difference
    if (difference > 64) far++
  }
  return { mean: sum / data.length, far: far / data.length }
}

/** Adds a model of the given kind, for images of 8 × 8 pixels unless told otherwise. */
function add(kind: 'brightness' | 'identity' | 'garbage', inputSize = 8) {
  const bytes = kind === 'garbage' ? new Uint8Array([1, 2, 3]) : (kind === 'identity' ? identityModel : brightnessModel)(8)
  return masking.addUserModel(
    new Blob([bytes]),
    { label: kind, inputSize, mean: [0, 0, 0], std: [1, 1, 1] },
    new AbortController().signal,
  )
}

/** Masks the square with the first stored model and samples its middle and its corner. */
async function maskWithStored() {
  const [provider] = await masking.userProviders()
  const mask = await provider!.mask(square(), new AbortController().signal)
  return { backend: provider!.backend, size: [mask.width, mask.height], middle: at(mask, 32, 32), corner: at(mask, 2, 2) }
}

async function cacheEntries() {
  let entries = 0
  for (const name of await caches.keys()) entries += (await (await caches.open(name)).keys()).length
  return entries
}

const harness = { masking, square, at, portrait, compare, add, maskWithStored, cacheEntries, loadModelFile, sha256, brightnessModel }

declare global {
  interface Window {
    masks: typeof harness
  }
}

window.masks = harness
