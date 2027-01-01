/** The drawing of one node's preview. */
import { RecipeError, type Graph } from '../../engine'
import type { EditorPhoto } from '../photo'
import type { Drawer } from '../render'
import { mattePictures } from './jobs'
import type { PreviewStore } from './previewStore'

/** The longest edge of a node's preview. */
const size = 448

export interface Job {
  photo: EditorPhoto
  graph: Graph
  /** Every node of the canvas, whose drawings the renderer keeps. */
  nodes: readonly string[]
  /** One token for as long as a node can be drawn, to tell a picture drawn for one that no longer can. */
  life: object
  key: string
  /** Where in its loop a moving node is drawn. */
  phase?: number | undefined
  /** Given with a frame of what is playing; ends the playing when the frame cannot be drawn. */
  stop?: (() => void) | undefined
}

/** Draws one node's picture and puts it on its card, unless the node can no longer be drawn. */
export async function drawJob(drawer: Drawer, store: PreviewStore, id: string, job: Job, stale: () => boolean, newest: () => boolean) {
  try {
    const picture = await drawer.draw({ ...job.photo, pictures: { ...job.photo.pictures, ...mattePictures } }, job.graph, {
      size,
      preview: true,
      ...(job.phase !== undefined && { phase: job.phase }),
      sides: { owner: 'canvas', nodes: job.nodes },
    })
    if (stale()) return void ('close' in picture && picture.close())
    // A picture of an earlier change is shown on the way to the newest.
    store.set(id, { picture, busy: !job.stop && !newest() })
  } catch (error) {
    // Every frame is soon no longer the newest, and what cannot be drawn is still to be said.
    if (stale() || (!job.stop && !newest())) return
    job.stop?.()
    if (!(error instanceof RecipeError)) console.warn('A node could not be drawn', error)
    const problem = error instanceof Error ? error.message : String(error)
    store.set(id, { picture: store.get(id).picture, problem, busy: false })
  }
}
