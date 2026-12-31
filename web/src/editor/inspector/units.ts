/** A setting's number as it is read: the unit after it, and how many of that unit make one. */
export interface Unit {
  suffix: string
  scale: number
}

const plain: Unit = { suffix: '', scale: 1 }

/** For numbers shown as percentages of 1 that fall outside what `unitOf` reads so. */
export const factor: Unit = { suffix: '%', scale: 100 }

/**
 * Derived from the setting itself: a direction is in degrees, and a fraction, such as a share of
 * the picture or of an effect, reads as a percentage. Counts and factors stay as they are.
 */
export function unitOf(param: { id: string; min: number; max: number; integer?: boolean | undefined }): Unit {
  if (param.max === 360 || param.id === 'angle' || param.id === 'hue') return { suffix: '°', scale: 1 }
  // Saturation, and Bloom's radius and Vignette's size, are factors or shares that pass 1.
  if (['saturation', 'area', 'scale'].includes(param.id)) return factor
  if (!param.integer && param.min >= -1 && param.max <= 1) return { suffix: '%', scale: 100 }
  return plain
}

/** Where a setting changes nothing, for those whose zero is no such place. */
export const neutralOf = (id: string): number | undefined => ({ gamma: 1, saturation: 1, zoom: 100 })[id]

/** For numbers that are percentages already. */
export const percent: Unit = { suffix: '%', scale: 1 }
