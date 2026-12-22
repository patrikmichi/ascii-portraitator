import type { StyleEffect } from '../../engine'
import { ascii } from './ascii'
import { fullBlock, halfBlock } from './blocks'
import { braille } from './braille'
import { crosshatch } from './crosshatch'
import { dither } from './dither'
import { edgeAscii } from './edgeAscii'
import { engraved } from './engraved'
import { halftone } from './halftone'
import { hexMosaic } from './hexMosaic'
import { led } from './led'
import { mosaic } from './mosaic'
import { pixel } from './pixel'
import { posterInk } from './posterInk'
import { scanlines } from './scanlines'
import { stipple } from './stipple'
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
  edgeAscii,
  led,
  stipple,
  engraved,
  mosaic,
]
