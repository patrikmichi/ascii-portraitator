import { anyBackend } from '../masking/models'
import { runFaceDetector } from '../masking/runner'
import { loadModelFile, type ModelFile } from '../masking/store'
import modelUrl from './blaze-face-short-587fa34c.onnx?url'
import type { Face } from './types'

/** BlazeFace short range, served by the app so that the photo stays on the device. */
export const faceModel: ModelFile = {
  url: modelUrl,
  size: 418465,
  sha256: '587fa34c93de9a523e691669d2405671d67faad86e595e9a63c6d3db401f18f4',
}

/** The faces of the photo, the largest first, found off the page's thread. */
export async function detectFaces(image: ImageData, signal: AbortSignal): Promise<Face[]> {
  const model = {
    key: faceModel.url,
    backends: await anyBackend(),
    bytes: (abort: AbortSignal) => loadModelFile(faceModel, abort),
  }
  return (await runFaceDetector(model, image, signal)).faces
}
