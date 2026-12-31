import { createContext, useContext, useEffect, useState } from 'react'
import type { Recipe } from '../../engine'
import { registry } from '../../effects'
import type { EditorPhoto } from '../photo'
import { createDrawer } from '../render'

/** The photo the preview shows, which the histogram is of and the position pads are drawn with. */
export const HistogramPhoto = createContext<EditorPhoto | undefined>(undefined)

/** Enough pixels for a smooth histogram, and few enough to count beside a drag. */
const countedEdge = 256

const drawer = createDrawer('histogram')

/** The recipe up to the curves, which is the picture they take their tones from. */
const before = (recipe: Recipe, effect: string): Recipe => {
  const last = registry.post.findIndex(({ id }) => id === effect)
  return { ...recipe, post: recipe.post.filter((step) => registry.post.findIndex(({ id }) => id === step.id) < last) }
}

/** How many pixels of the picture that enters an effect have each brightness, once counted. */
export function useHistogram(recipe: Recipe, effect: string): Uint32Array | undefined {
  const photo = useContext(HistogramPhoto)
  const [counts, setCounts] = useState<Uint32Array>()
  const counted = JSON.stringify(before(recipe, effect))
  const { image, mask, faces, crop, turn, picture } = photo ?? {}
  // The worker would otherwise keep the photo and a renderer for a graph that is gone.
  useEffect(() => () => drawer.dispose(), [])
  useEffect(() => {
    if (!image) return
    let dropped = false
    // Once the settings it is of have come to rest.
    const timer = setTimeout(() => {
      drawer
        .count({ image, mask, faces, crop, turn, picture } as EditorPhoto, JSON.parse(counted) as Recipe, {
          size: countedEdge,
          preview: true,
        })
        .then((next) => !dropped && setCounts(next))
        .catch((error) => console.warn('The histogram could not be counted', error))
    }, 150)
    return () => {
      dropped = true
      clearTimeout(timer)
    }
  }, [image, mask, faces, crop, turn, picture, counted])
  return counts
}
