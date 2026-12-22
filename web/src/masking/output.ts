/** A model's output as a mask at the model's size. */
import type { Output } from './store'
import type { Mask } from './types'

export interface Tensor {
  dims: readonly number[]
  type: string
  data: unknown
}

/** Whether values cannot be opacities. Resizing inside a model can overshoot 0 and 1 by a part of that range. */
export const looksLikeLogits = (data: Float32Array) => data.some((value) => value < -0.5 || value > 1.5)

/**
 * The mask in a one-channel output, or nothing when the output is not one. Without `output`,
 * the values tell whether they are logits, which can differ between photos.
 */
export function readMask({ dims, type, data }: Tensor, output?: Output): Mask | undefined {
  if (type !== 'float32' || !(data instanceof Float32Array) || dims.length < 2) return undefined
  const channelFirst = dims.slice(0, -2).every((dimension) => dimension === 1)
  const channelLast = dims.length === 4 && dims[0] === 1 && dims[3] === 1
  if (!channelFirst && !channelLast) return undefined
  const [height, width] = channelFirst ? dims.slice(-2) : dims.slice(1, 3)
  const logits = output ? output === 'logits' : looksLikeLogits(data)
  const bytes = new Uint8Array(data.length)
  for (let i = 0; i < data.length; i++) {
    const value = logits ? 1 / (1 + Math.exp(-data[i]!)) : Math.max(0, Math.min(1, data[i]!))
    bytes[i] = Math.round(255 * value)
  }
  return { width: width!, height: height!, data: bytes }
}
