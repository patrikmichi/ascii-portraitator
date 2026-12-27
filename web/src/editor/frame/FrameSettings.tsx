import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import type { Mask } from '../../masking/types'
import type { Face } from '../../portrait/types'
import { NumberSetting } from '../inspector/NumberSetting'
import { SelectSetting } from '../inspector/SelectSetting'
import { percent } from '../inspector/units'
import { aspects, fitFace, fitSubject, reshaped, zoomed, zoomOf, type Frame, type FrameAspect } from './crop'

interface Props {
  image: ImageData | undefined
  mask: Mask | undefined
  /** Whether the subject is cut out, by the mask or by the photo's own transparency. */
  cutout: boolean
  /** Absent while they are looked for. */
  faces: readonly Face[] | undefined
  frame: Frame | undefined
  onChange(frame: Frame | undefined, transient?: boolean): void
  onCommit(): void
}

export function FrameSettings({ image, mask, cutout, faces, frame, onChange, onCommit }: Props) {
  const size = image ?? { width: 1, height: 1 }
  const aspect = frame?.aspect ?? 'original'
  const zoom = frame ? zoomOf(frame, size) : 100
  const whole: Frame = { aspect: 'original', crop: { x: 0, y: 0, width: size.width, height: size.height } }

  const toSubject = () => {
    const fitted = fitSubject(image!, mask, aspect, frame?.crop)
    if (fitted) onChange(fitted)
    else toast.error('The subject cannot be fitted. The cutout holds none, or this shape would be larger than a crop can be.')
  }

  return (
    <>
      <SelectSetting
        label="Aspect ratio"
        value={aspect}
        options={aspects}
        disabled={!image}
        onChange={(value) => onChange(reshaped(frame, size, value as FrameAspect))}
      />
      <div className="flex flex-col gap-2">
        <Button variant="outline" disabled={!image || !faces?.length} onClick={() => onChange(fitFace(size, faces!, aspect, frame?.crop))}>
          Fit to face
        </Button>
        {image && faces?.length === 0 && <p className="text-xs text-muted-foreground">No face found</p>}
        <Button variant="outline" disabled={!image || !cutout} onClick={toSubject}>
          Fit to subject
        </Button>
        {image && !cutout && <p className="text-xs text-muted-foreground">Fit to subject needs the cutout.</p>}
      </div>
      <NumberSetting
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
