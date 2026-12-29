import type { ParamValue } from '../../engine'
import { adjustParams, defaultFaceDetail } from '../catalog'
import type { SectionProps } from './context'
import { NumberSetting } from './NumberSetting'
import { ParamSetting } from './ParamSetting'

interface Props extends SectionProps {
  /** How many faces the photo has, unknown while they are looked for. */
  faces: number | undefined
}

export function AdjustSection({ recipe, disabled, change, commit, faces }: Props) {
  // Automatic exposure stands first, before face detail and the settings made by hand.
  const auto = adjustParams.find((param) => param.id === 'auto')!
  const manual = adjustParams.filter((param) => param !== auto)
  const set = (id: string, value: ParamValue, transient?: boolean) =>
    change((now) => ({ ...now, adjust: { ...now.adjust, [id]: value as number } }), transient)
  const setting = (param: (typeof adjustParams)[number]) => (
    <ParamSetting
      key={param.id}
      param={param}
      value={recipe.adjust[param.id]!}
      disabled={disabled}
      onCommit={commit}
      onChange={set}
    />
  )
  return (
    <div className="flex flex-col gap-4">
      {setting(auto)}
      <div className="flex flex-col gap-1">
        <NumberSetting
          label="Face detail"
          value={recipe.faceDetail}
          initial={defaultFaceDetail}
          min={0}
          max={1}
          step={0.01}
          disabled={disabled || !faces}
          onChange={(faceDetail, transient) => change((now) => ({ ...now, faceDetail }), transient)}
          onCommit={commit}
        />
        {!disabled && !faces && (
          <p className="text-xs text-muted-foreground">{faces === 0 ? 'No face found' : 'Looking for a face…'}</p>
        )}
      </div>
      {manual.map(setting)}
    </div>
  )
}
