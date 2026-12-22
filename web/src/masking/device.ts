/** What this browser offers for running models. */

interface Adapter {
  features: ReadonlySet<string>
}

export async function webgpuAdapter(): Promise<Adapter | undefined> {
  const { gpu } = navigator as Navigator & { gpu?: { requestAdapter(): Promise<Adapter | null> } }
  // The WebGPU build of the runtime suspends WebAssembly while the GPU works.
  if (!gpu || !('Suspending' in WebAssembly)) return undefined
  return (await gpu.requestAdapter()) ?? undefined
}
