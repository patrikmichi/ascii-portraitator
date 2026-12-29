import { Button } from '@/components/ui/button'
import type { Backdrop, Recipe } from '../../engine'
import { ColorSetting } from '../inspector/ColorSetting'
import type { SectionProps } from '../inspector/context'
import { NumberSetting } from '../inspector/NumberSetting'
import { SelectSetting } from '../inspector/SelectSetting'
import { factor } from '../inspector/units'
import type { contrastProblem } from './contrast'
import { ContrastNotice } from './ContrastNotice'

export const backgrounds: readonly { value: Backdrop; label: string }[] = [
  { value: 'palette', label: 'Look color' },
  { value: 'color', label: 'Color' },
  { value: 'gradient', label: 'Gradient' },
  { value: 'picture', label: 'Your picture' },
  { value: 'transparent', label: 'Transparent' },
  { value: 'blurred', label: 'Blurred photo' },
  { value: 'original', label: 'Original photo' },
]

const fits = [
  { value: 'cover', label: 'Fill' },
  { value: 'contain', label: 'Whole' },
]

const shapes = [
  { value: 'linear', label: 'Linear' },
  { value: 'radial', label: 'Radial' },
]

export interface PictureProps {
  /** Whether a background picture of the user's own is there. */
  chosen: boolean
  onChoose(): void
  onRemove(): void
}

interface Props extends SectionProps {
  /** The look as made. */
  own: Recipe
  picture: PictureProps
  /** Where the artwork is hard to make out, with the change that helps if one does. */
  problem: ReturnType<typeof contrastProblem>
}

export function BackgroundSettings({ recipe, own, cutout, disabled, change, commit, picture, problem }: Props) {
  const off = disabled || !cutout
  const { backdrop, backdropGradient, backdropPicture } = recipe
  const set = (part: Partial<Recipe>, transient?: boolean) => change((now) => ({ ...now, ...part }), transient)
  const gradient = (part: Partial<Recipe['backdropGradient']>, transient?: boolean) =>
    change((now) => ({ ...now, backdropGradient: { ...now.backdropGradient, ...part } }), transient)
  const fitted = (part: Partial<Recipe['backdropPicture']>, transient?: boolean) =>
    change((now) => ({ ...now, backdropPicture: { ...now.backdropPicture, ...part } }), transient)
  // What is drawn behind is set whether or not the cutout is on.
  const covering = backdrop !== 'palette' && backdrop !== 'transparent'
  return (
    <>
      <SelectSetting label="Mode" value={backdrop} options={backgrounds} disabled={off} onChange={(next) => set({ backdrop: next as Backdrop })} />
      {backdrop === 'color' && (
        <ColorSetting
          label="Background color"
          value={recipe.backdropColor}
          disabled={disabled}
          onChange={(backdropColor, transient) => set({ backdropColor }, transient)}
          onCommit={commit}
        />
      )}
      {backdrop === 'gradient' && (
        <>
          <ColorSetting label="From" value={backdropGradient.from} disabled={disabled} onChange={(from, transient) => gradient({ from }, transient)} onCommit={commit} />
          <ColorSetting label="To" value={backdropGradient.to} disabled={disabled} onChange={(to, transient) => gradient({ to }, transient)} onCommit={commit} />
          <SelectSetting
            label="Shape"
            value={backdropGradient.shape}
            options={shapes}
            disabled={disabled}
            onChange={(shape) => gradient({ shape: shape as 'linear' | 'radial' })}
          />
          {backdropGradient.shape === 'linear' && (
            <NumberSetting
              id="angle"
              label="Angle"
              value={backdropGradient.angle}
              initial={own.backdropGradient.angle}
              min={0}
              max={360}
              step={1}
              integer
              disabled={disabled}
              onChange={(angle, transient) => gradient({ angle }, transient)}
              onCommit={commit}
            />
          )}
        </>
      )}
      {backdrop === 'picture' && (
        <>
          {!picture.chosen && !disabled && (
            <p className="text-xs text-muted-foreground">This look uses a picture of your own, which is not part of it. Choose one.</p>
          )}
          <div className="flex gap-2">
            <Button variant="outline" className="flex-1" disabled={disabled} onClick={picture.onChoose}>
              {picture.chosen ? 'Change picture' : 'Choose picture'}
            </Button>
            {picture.chosen && (
              <Button variant="ghost" disabled={disabled} onClick={picture.onRemove}>
                Remove
              </Button>
            )}
          </div>
          <SelectSetting label="Fit" value={backdropPicture.fit} options={fits} disabled={disabled} onChange={(fit) => fitted({ fit: fit as 'cover' | 'contain' })} />
          <NumberSetting
            label="Picture softness"
            value={backdropPicture.softness}
            initial={own.backdropPicture.softness}
            min={0}
            max={1}
            step={0.01}
            disabled={disabled}
            onChange={(softness, transient) => fitted({ softness }, transient)}
            onCommit={commit}
          />
        </>
      )}
      {backdrop === 'blurred' && (
        <NumberSetting
          label="Softness"
          unit={factor}
          value={recipe.backdropSoftness}
          initial={own.backdropSoftness}
          min={0.25}
          max={4}
          step={0.05}
          disabled={disabled}
          onChange={(backdropSoftness, transient) => set({ backdropSoftness }, transient)}
          onCommit={commit}
        />
      )}
      {covering && (
        <NumberSetting
          label="Background opacity"
          value={recipe.backdropOpacity}
          initial={own.backdropOpacity}
          min={0}
          max={1}
          step={0.01}
          disabled={disabled}
          onChange={(backdropOpacity, transient) => set({ backdropOpacity }, transient)}
          onCommit={commit}
        />
      )}
      {!disabled && !cutout && <p className="text-xs text-muted-foreground">Cut out the person first.</p>}
      {!disabled && <ContrastNotice problem={problem} change={change} />}
    </>
  )
}
