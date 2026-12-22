import type { StyleEffect } from '../../engine'
import { ascii } from './ascii'
import { fullBlock, halfBlock } from './blocks'
import { braille } from './braille'
import { circlePacking } from './circlePacking'
import { cmykHalftone } from './cmykHalftone'
import { comic } from './comic'
import { concentricRings } from './concentricRings'
import { contourMap } from './contourMap'
import { crossStitch } from './crossStitch'
import { crosshatch } from './crosshatch'
import { dither } from './dither'
import { edgeAscii } from './edgeAscii'
import { engraved } from './engraved'
import { fallingCode } from './fallingCode'
import { flowLines } from './flowLines'
import { fuseBeads } from './fuseBeads'
import { halftone } from './halftone'
import { hexMosaic } from './hexMosaic'
import { knit } from './knit'
import { led } from './led'
import { lowPoly } from './lowPoly'
import { mosaic } from './mosaic'
import { oilPaint } from './oilPaint'
import { paperCut } from './paperCut'
import { pencilSketch } from './pencilSketch'
import { pixel } from './pixel'
import { posterInk } from './posterInk'
import { risograph } from './risograph'
import { scanlines } from './scanlines'
import { spiral } from './spiral'
import { stainedGlass } from './stainedGlass'
import { stipple } from './stipple'
import { toyBricks } from './toyBricks'
import { triangles } from './triangles'
import { typewriter } from './typewriter'
import { voxel } from './voxel'
import { waveLines } from './waveLines'
import { woodcut } from './woodcut'
import { wordFill } from './wordFill'

export { styleGroups, type StyleGroup } from './groups'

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
  wordFill,
  fallingCode,
  typewriter,
  cmykHalftone,
  risograph,
  woodcut,
  comic,
  paperCut,
  contourMap,
  waveLines,
  spiral,
  flowLines,
  concentricRings,
  lowPoly,
  stainedGlass,
  triangles,
  circlePacking,
  toyBricks,
  crossStitch,
  knit,
  fuseBeads,
  oilPaint,
  pencilSketch,
]
