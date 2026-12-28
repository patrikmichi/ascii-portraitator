import { falProvider, type MaskProvider } from '../../masking'

/** An endpoint the user names. What it returns is part of which model it is, so that a changed answer runs again. */
export function customModel(endpoint: string, returns: 'cutout' | 'mask'): MaskProvider {
  return { ...falProvider(endpoint, returns), id: `fal:${endpoint}:${returns}` }
}
