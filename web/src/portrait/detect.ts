import { anyBackend } from '../masking/models'
import type { Turn } from '../engine'
import { runFaceDetector } from '../masking/runner'
import { loadModelFile, type ModelFile } from '../masking/store'
import modelUrl from './blaze-face-short-587fa34c.onnx?url'
import type { Face } from './types'

export type Quarter = 0 | 90 | 180 | 270

/** BlazeFace short range, served by the app so that the photo stays on the device. */
export const faceModel: ModelFile = {
  url: modelUrl,
  size: 418465,
  sha256: '587fa34c93de9a523e691669d2405671d67faad86e595e9a63c6d3db401f18f4',
}

/**
 * The quarter turns that stand the faces of a photo as `turn` shows them. A mirrored face is found
 * like any other and a straightened one nearly so, but hardly one on its side or upside down.
 */
export const faceQuarter = ({ rotate = 0, flipY = false }: Turn = {}) => ((rotate + (flipY ? 180 : 0)) % 360) as Quarter

/**
 * The faces of the photo, the largest first, found off the page's thread. They are looked for with
 * the photo stood as `turn` shows it, and given in the photo's own pixels.
 */
export async function detectFaces(image: ImageData, signal: AbortSignal, turn?: Turn): Promise<Face[]> {
  const model = {
    key: faceModel.url,
    backends: await anyBackend(),
    bytes: (abort: AbortSignal) => loadModelFile(faceModel, abort),
  }
  return (await runFaceDetector(model, image, signal, faceQuarter(turn))).faces
}
