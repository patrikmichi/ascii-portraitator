export const noiseSize = 64

let matrix: Float32Array | undefined

/**
 * A tileable matrix of thresholds from 0 to 1 without low frequencies: each value marks the
 * largest empty area left by the smaller ones.
 */
export function blueNoise(): Float32Array {
  if (matrix) return matrix
  const count = noiseSize * noiseSize
  const near: [number, number, number][] = []
  for (let y = -5; y <= 5; y++) {
    for (let x = -5; x <= 5; x++) near.push([x, y, Math.exp(-(x * x + y * y) / 4.5)])
  }
  const energy = new Float64Array(count)
  // A little fixed disorder, so that equal voids are not filled in scanning order.
  for (let i = 0; i < count; i++) energy[i] = ((Math.imul(i + 1, 2654435761) >>> 0) / 4294967296) * 1e-3
  const taken = new Uint8Array(count)
  matrix = new Float32Array(count)
  for (let rank = 0; rank < count; rank++) {
    let best = 0
    let lowest = Infinity
    for (let i = 0; i < count; i++) {
      if (!taken[i] && energy[i]! < lowest) {
        lowest = energy[i]!
        best = i
      }
    }
    taken[best] = 1
    matrix[best] = (rank + 0.5) / count
    for (const [x, y, weight] of near) {
      const at =
        ((Math.floor(best / noiseSize) + y + noiseSize) % noiseSize) * noiseSize +
        (((best % noiseSize) + x + noiseSize) % noiseSize)
      energy[at] = energy[at]! + weight
    }
  }
  return matrix
}
