import { useEffect, useRef } from 'react'
import { FlipHorizontal2Icon, FlipVertical2Icon, RotateCcwSquareIcon, RotateCwSquareIcon } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import type { Mask } from '../../masking/types'
import type { Face } from '../../portrait/types'
import { turnedFaces, type Turn } from '../../engine'
import { IconButton } from '../IconButton'
import { NumberSetting } from '../inspector/NumberSetting'
import { SelectSetting } from '../inspector/SelectSetting'
import { percent } from '../inspector/units'
import { aspects, fitFace, fitSubject, reshaped, zoomed, zoomOf, type Frame, type FrameAspect } from './crop'
import { changing, mirrored, rotated, turnedSize, type Turned } from './turn'

const degrees = { suffix: '°', scale: 1 }

interface Props {
  image: ImageData | undefined
  mask: Mask | undefined
  /** Whether `mask` is still being brushed, and so is not yet the one to fit to. */
  painting: boolean
  /** Whether the subject is cut out, by the mask or by the photo's own transparency. */
  cutout: boolean
  /** Absent while they are looked for. */
  faces: readonly Face[] | undefined
  turn: Turn | undefined
  frame: Frame | undefined
  onTurn(turned: Turned, transient?: boolean): void
  onChange(frame: Frame | undefined, transient?: boolean): void
  onCommit(): void
}

export function FrameSettings({ image, mask, painting, cutout, faces, turn, frame, onTurn, onChange, onCommit }: Props) {
  const size = image ? turnedSize(image, turn) : { width: 1, height: 1 }
  const aspect = frame?.aspect ?? 'original'
  const zoom = frame ? zoomOf(frame, size) : 100
  const whole: Frame = { aspect: 'original', crop: { x: 0, y: 0, width: size.width, height: size.height } }

  // What is shown now. The search for the subject takes a while, and what it was asked
  // about may be gone by the time it answers.
  const shown = useRef<readonly unknown[]>([])
  useEffect(() => {
    shown.current = [image, mask, turn, frame]
    return () => {
      shown.current = []
    }
  }, [image, mask, turn, frame])

  // A press that waits for the strokes to be painted, with what it was about.
  const pressed = useRef<readonly unknown[]>(undefined)
  const toSubject = async () => {
    if (painting) return void (pressed.current = [image, turn, frame])
    const asked = shown.current
    const fitted = await fitSubject(image!, mask, aspect, frame?.crop, turn)
    if (shown.current !== asked) return
    if (fitted) onChange(fitted)
    else toast.error('The subject cannot be fitted. The cutout holds none, or this shape would be larger than a crop can be.')
  }
  useEffect(() => {
    const about = pressed.current
    if (painting || !about) return
    pressed.current = undefined
    if ([image, turn, frame].every((each, i) => each === about[i])) void toSubject()
  }, [painting])
  const placed = [
    { label: 'Rotate left', Icon: RotateCcwSquareIcon, next: () => rotated(image!, turn, frame, 270) },
    { label: 'Rotate right', Icon: RotateCwSquareIcon, next: () => rotated(image!, turn, frame, 90) },
    { label: 'Flip horizontally', Icon: FlipVertical2Icon, next: () => mirrored(image!, turn, frame, 'x') },
    { label: 'Flip vertically', Icon: FlipHorizontal2Icon, next: () => mirrored(image!, turn, frame, 'y') },
  ]

  return (
    <>
      <div role="group" aria-label="Rotate and flip" className="flex justify-between gap-2">
        {placed.map(({ label, Icon, next }) => (
          <IconButton key={label} label={label} variant="outline" className="flex-1" disabled={!image} onClick={() => onTurn(next())}>
            <Icon />
          </IconButton>
        ))}
      </div>
      <NumberSetting
        label="Straighten"
        unit={degrees}
        value={turn?.straighten ?? 0}
        initial={0}
        min={-45}
        max={45}
        step={0.1}
        disabled={!image}
        onChange={(straighten, transient) => onTurn({ turn: changing({ ...turn, straighten }), frame }, transient)}
        onCommit={onCommit}
      />
      <SelectSetting
        label="Aspect ratio"
        value={aspect}
        options={aspects}
        disabled={!image}
        onChange={(value) => onChange(reshaped(frame, size, value as FrameAspect))}
      />
      <div className="flex flex-col gap-2">
        <Button variant="outline" disabled={!image || !faces?.length} onClick={() => onChange(fitFace(size, turnedFaces(faces!, image!, turn), aspect, frame?.crop))}>
          Fit to face
        </Button>
        {image && faces?.length === 0 && <p className="text-xs text-muted-foreground">No face found</p>}
        <Button variant="outline" disabled={!image || !cutout} onClick={toSubject}>
          Fit to subject
        </Button>
        {image && !cutout && <p className="text-xs text-muted-foreground">Fit to subject needs the cutout.</p>}
      </div>
      <NumberSetting
        id="zoom"
        label="Zoom"
        unit={percent}
        value={zoom}
        initial={100}
        min={Math.min(50, zoom)}
        max={Math.max(400, zoom)}
        step={1}
        integer
        disabled={!image}
        onChange={(value, transient) => onChange(zoomed(frame ?? whole, size, value), transient)}
        onCommit={onCommit}
      />
    </>
  )
}
