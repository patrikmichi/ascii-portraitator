import type { PostEffect } from '../../engine'
import { bloom } from './bloom'
import { chromaticAberration } from './chromaticAberration'
import { crt } from './crt'
import { glitch } from './glitch'
import { grain } from './grain'
import { outline } from './outline'
import { vignette } from './vignette'

/** In the order they apply: what is part of the artwork, then the lens and screen, then the film. */
export const post: PostEffect[] = [outline, bloom, glitch, chromaticAberration, crt, vignette, grain]
