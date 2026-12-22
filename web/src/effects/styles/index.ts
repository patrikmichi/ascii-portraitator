import type { StyleEffect } from '../../engine'
import { ascii } from './ascii'
import { fullBlock, halfBlock } from './blocks'
import { braille } from './braille'
import { crosshatch } from './crosshatch'
import { dither } from './dither'
import { halftone } from './halftone'
import { hexMosaic } from './hexMosaic'
import { pixel } from './pixel'
import { posterInk } from './posterInk'
import { scanlines } from './scanlines'
import { voxel } from './voxel'

export const styles: StyleEffect[] = [
  ascii,
  dither,
  voxel,
  pixel,
  halfBlock,
  fullBlock,
  braille,
  halftone,
  crosshatch,
  hexMosaic,
  posterInk,
  scanlines,
]
