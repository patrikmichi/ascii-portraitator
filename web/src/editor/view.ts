/** Zoom and pan of the stage. */

export interface Size {
  width: number
  height: number
}

export interface Point {
  x: number
  y: number
}

export interface View {
  /** Screen pixels for each picture pixel. Absent while the picture fits the stage. */
  zoom: number | undefined
  /** The point of the picture in the middle of the stage, as shares of its width and height. */
  at: Point
}

export const fitted: View = { zoom: undefined, at: { x: 0.5, y: 0.5 } }

export const minZoom = 0.1
export const maxZoom = 8
const steps = [minZoom, 0.25, 0.33, 0.5, 0.67, 0.75, 1, 1.5, 2, 3, 4, 6, maxZoom]

/** The next zoom level in or out. */
export const stepped = (zoom: number, direction: 1 | -1): number =>
  direction > 0
    ? (steps.find((each) => each > zoom * 1.001) ?? maxZoom)
    : (steps.findLast((each) => each < zoom * 0.999) ?? minZoom)

/** The picture on the stage, in the stage's pixels. */
export interface Placement extends Size {
  left: number
  top: number
  /** Screen pixels for each picture pixel. */
  zoom: number
  /** Whether part of the picture is outside the stage. */
  movable: boolean
}

const along = (at: number, length: number, room: number) =>
  length <= room ? (room - length) / 2 : Math.min(0, Math.max(room - length, room / 2 - at * length))

/** `picture` is the size the picture has at 100 percent, in the stage's pixels. */
export function place(view: View, picture: Size, box: Size): Placement {
  const zoom = view.zoom ?? Math.min(box.width / picture.width, box.height / picture.height)
  const width = picture.width * zoom
  const height = picture.height * zoom
  return {
    zoom,
    width,
    height,
    left: along(view.at.x, width, box.width),
    top: along(view.at.y, height, box.height),
    movable: width > box.width + 0.5 || height > box.height + 0.5,
  }
}

const middle = (left: number, top: number, width: number, height: number, box: Size): Point => ({
  x: (box.width / 2 - left) / width,
  y: (box.height / 2 - top) / height,
})

/** The view with the picture moved by so many stage pixels. */
export function panned(view: View, dx: number, dy: number, picture: Size, box: Size): View {
  const { left, top, width, height, movable } = place(view, picture, box)
  if (!movable) return view
  const x = along(view.at.x, width, box.width) === left ? left + dx : left
  const moved = middle(x, top + dy, width, height, box)
  // Kept inside what can be shown, so that dragging back moves at once.
  const next = place({ ...view, at: moved }, picture, box)
  return { ...view, at: middle(next.left, next.top, width, height, box) }
}

/** Another zoom, with the part of the picture under `point` staying there. */
export function zoomedAt(view: View, zoom: number, point: Point, picture: Size, box: Size): View {
  const now = place(view, picture, box)
  const next = Math.min(maxZoom, Math.max(Math.min(minZoom, now.zoom), zoom))
  const grow = next / now.zoom
  const left = point.x - (point.x - now.left) * grow
  const top = point.y - (point.y - now.top) * grow
  return { zoom: next, at: middle(left, top, now.width * grow, now.height * grow, box) }
}

/** The part of the placed picture that is on the stage, in the picture's own pixels as placed. */
export function visiblePart({ left, top, width, height }: Placement, box: Size) {
  const x = Math.max(0, -left)
  const y = Math.max(0, -top)
  return { x, y, width: Math.min(width, box.width - left) - x, height: Math.min(height, box.height - top) - y }
}
