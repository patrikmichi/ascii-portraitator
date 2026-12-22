/** What this browser offers for running models. */

export async function webgpuAdapter(): Promise<object | undefined> {
  const { gpu } = navigator as Navigator & { gpu?: { requestAdapter(): Promise<object | null> } }
  // The WebGPU build of the runtime suspends WebAssembly while the GPU works.
  if (!gpu || !('Suspending' in WebAssembly)) return undefined
  return (await gpu.requestAdapter()) ?? undefined
}
