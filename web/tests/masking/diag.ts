import * as ort from 'onnxruntime-web/jspi'
import mjs from 'onnxruntime-web/ort-wasm-simd-threaded.jspi.mjs?url'
import wasm from 'onnxruntime-web/ort-wasm-simd-threaded.jspi.wasm?url'
import { resample } from '../../src/engine'
import { decodeImage } from '../../src/masking/providers'
import nodes from './diag-nodes.json'
import portraitUrl from './portrait.jpg?url'

ort.env.wasm.wasmPaths = { mjs, wasm }
ort.env.wasm.numThreads = 1

async function diagnose() {
  const image = await decodeImage(await (await fetch(portraitUrl)).blob())
  const pixels = resample(image, 512, 640).data
  const area = 512 * 640
  const values = new Float32Array(3 * area)
  for (let c = 0; c < 3; c++) for (let i = 0; i < area; i++) values[c * area + i] = pixels[i * 4 + c]! / 127.5 - 1
  const models = {
    fp16: await (await fetch('/models/modnet-fp16-fa2fa546.onnx')).arrayBuffer(),
    fp32: await (await fetch('/diag/fp32.onnx')).arrayBuffer(),
  }
  let reference: Float32Array | undefined
  async function measure(label: string, precision: 'fp16' | 'fp32', options: ort.InferenceSession.SessionOptions) {
    try {
      const session = await ort.InferenceSession.create(new Uint8Array(models[precision].slice(0)), options)
      const start = performance.now()
      const out = await session.run({ input: new ort.Tensor('float32', values, [1, 3, 640, 512]) })
      const data = (await out['output']!.getData()) as Float32Array
      const seconds = (performance.now() - start) / 1000
      reference ??= data
      let sum = 0
      for (let i = 0; i < data.length; i++) sum += Math.abs(data[i]! - reference[i]!)
      console.log(`DIAG ${label}: ${((255 * sum) / data.length).toFixed(3)} ${seconds.toFixed(1)}s`)
      await session.release()
    } catch (error) {
      console.log(`DIAG ${label}: ${String(error).slice(0, 200)}`)
    }
  }
  await measure('wasm fp32', 'fp32', { executionProviders: ['wasm'] })
  await measure('wasm fp16', 'fp16', { executionProviders: ['wasm'] })
  for (const precision of ['fp32', 'fp16'] as const) {
    for (const preferredLayout of ['NHWC', 'NCHW'] as const) {
      await measure(`${precision} ${preferredLayout}`, precision, {
        executionProviders: [{ name: 'webgpu', preferredLayout }],
      })
    }
    await measure(`${precision} unoptimized`, precision, {
      executionProviders: ['webgpu'],
      graphOptimizationLevel: 'disabled',
    })
    for (const [op, names] of Object.entries(nodes[precision])) {
      await measure(`${precision} cpu ${op}`, precision, {
        executionProviders: [{ name: 'webgpu', forceCpuNodeNames: names }],
      })
    }
  }
}

Object.assign(window, { diagnose })
