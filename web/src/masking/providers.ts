/** Cutouts that need no model. */
import { runJob } from './background'
import type { ScreenOptions } from './mask'
import type { MaskProvider } from './types'

export function screenProvider(options?: ScreenOptions): MaskProvider {
  return {
    id: 'screen',
    label: 'Screen color',
    available: async () => true,
    mask: async (image, signal) => runJob({ kind: 'screen', image, options }, signal),
  }
}

export function importedProvider(file: Blob): MaskProvider {
  return {
    id: 'imported',
    label: 'Imported mask',
    available: async () => true,
    mask: async ({ width, height }, signal) => runJob({ kind: 'import', size: { width, height }, file }, signal),
  }
}
