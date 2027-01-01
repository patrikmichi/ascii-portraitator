/** What of each effect can be set on the picture itself. */
import type { Params, PostEffect } from '../../engine'

interface Size {
  width: number
  height: number
}

/** A circle or an oval around the effect's place, which grows with one of its settings. */
export interface Ring {
  param: string
  /** Its radii across and down, in the picture's pixels, where the setting is 1. */
  unit(params: Params, size: Size): readonly [number, number]
}

export interface Guided {
  ring?: Ring
  /** A level band that stays sharp: its height and how far it reaches either side. */
  band?: { middle: string; half: string }
  /** A line from the effect's place, turned by this setting in degrees. */
  angle?: string
}

const longest: Ring['unit'] = (_, { width, height }) => [Math.max(width, height), Math.max(width, height)]

const extras: Record<string, Guided> = {
  bloom: { ring: { param: 'area', unit: longest } },
  'zoom-blur': { ring: { param: 'clear', unit: longest } },
  // The oval that touches the edges at 1, and toward roundness the circle of the same kind.
  vignette: {
    ring: {
      param: 'scale',
      unit: ({ roundness }, { width, height }) => {
        const round = Math.hypot(width, height) * 0.3536
        const toward = (oval: number) => oval + (round - oval) * (roundness as number)
        return [toward(width / 2), toward(height / 2)]
      },
    },
  },
  'tilt-blur': { band: { middle: 'focus', half: 'band' } },
  kaleidoscope: { angle: 'angle' },
}

export const guidesOf = (id: string): Guided => extras[id] ?? {}

export const hasGuides = ({ id, params }: PostEffect): boolean => id in extras || params.some((param) => param.type === 'point')
