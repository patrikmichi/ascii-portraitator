/** Where the backdrops of its own lie in an image, for the renderer and the SVG alike. */
import { fitSize } from './geometry'
import type { Bitmap } from './bitmap'
import type { Photo } from './renderer'
import type { Recipe } from './recipe'
import { blur, premultiply, resample } from './sample'

export type Gradient = Recipe['backdropGradient']
export type PictureFit = Recipe['backdropPicture']['fit']

/**
 * The line of a gradient in an image, as CSS lays it: at 0 degrees from the bottom up, turning
 * clockwise, and long enough that both colors reach the corners. A radial one goes from the
 * middle to the corners.
 */
export function gradientLine(
  { angle, shape }: Gradient,
  width: number,
  height: number,
): [x1: number, y1: number, x2: number, y2: number] {
  const [x, y] = [width / 2, height / 2]
  if (shape === 'radial') return [x, y, width, height]
  const radians = (angle * Math.PI) / 180
  const sin = Math.sin(radians)
  const cos = -Math.cos(radians)
  const half = (Math.abs(width * sin) + Math.abs(height * cos)) / 2
  return [x - sin * half, y - cos * half, x + sin * half, y + cos * half]
}

/** The size a picture is drawn at, centered: filling the image, or whole inside it. */
export function pictureSize(
  picture: { width: number; height: number },
  fit: PictureFit,
  width: number,
  height: number,
): { width: number; height: number } {
  const scale = (fit === 'cover' ? Math.max : Math.min)(width / picture.width, height / picture.height)
  return { width: picture.width * scale, height: picture.height * scale }
}

/** A blurred copy of a picture, premultiplied, smaller and so softer as `softness` goes to 1. */
export function softened(picture: Bitmap, softness: number): Bitmap {
  const longest = Math.round(512 * (24 / 512) ** softness)
  const { width, height } = fitSize(picture, Math.min(longest, Math.max(picture.width, picture.height)))
  return blur(premultiply(resample(picture, width, height)))
}

/** Whether the recipe uses a picture that was not passed with the photo: the look color shows. */
export const missingPicture = (photo: Photo, recipe: Recipe): boolean =>
  recipe.backdrop === 'picture' && !photo.picture
