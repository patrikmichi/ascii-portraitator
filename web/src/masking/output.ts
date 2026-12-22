/** A model's output as a mask at the model's size. */
import type { Mask } from './types'

export interface Tensor {
  dims: readonly number[]
  type: string
  data: unknown
}

/** The mask in a one-channel output, or nothing when the output is not one. */
export function readMask({ dims, type, data }: Tensor): Mask | undefined {
  if (type !== 'float32' || !(data instanceof Float32Array) || dims.length < 2) return undefined
  const channelFirst = dims.slice(0, -2).every((dimension) => dimension === 1)
  const channelLast = dims.length === 4 && dims[0] === 1 && dims[3] === 1
  if (!channelFirst && !channelLast) return undefined
  const [height, width] = channelFirst ? dims.slice(-2) : dims.slice(1, 3)
  // Some models end in a sigmoid and some return logits.
  const logits = data.some((value) => value < 0 || value > 1)
  const bytes = new Uint8Array(data.length)
  for (let i = 0; i < data.length; i++) {
    bytes[i] = Math.round(255 * (logits ? 1 / (1 + Math.exp(-data[i]!)) : data[i]!))
  }
  return { width: width!, height: height!, data: bytes }
}
