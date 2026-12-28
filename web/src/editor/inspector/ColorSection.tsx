import type { ColorMode, Recipe } from '../../engine'
import { paletteList, paletteOf } from '../catalog'
import { ColorSetting } from './ColorSetting'
import type { SectionProps } from './context'
import { NumberSetting } from './NumberSetting'
import { Reveal } from './Reveal'
import { SelectSetting } from './SelectSetting'
import { SwitchSetting } from './SwitchSetting'

const modes = [
  { value: 'palette', label: 'Palette' },
  { value: 'photo', label: 'Photo' },
  { value: 'photo-palette', label: 'Detected' },
]

const paletteOptions = paletteList.map(({ id, label, background, ink, accent }) => ({
  value: id,
  label,
  icon: (
    <span aria-hidden="true" className="flex size-5 shrink-0 items-center justify-center gap-px rounded-sm border" style={{ background }}>
      <span className="size-1.5 rounded-full" style={{ background: ink }} />
      {accent && <span className="size-1.5 rounded-full" style={{ background: accent }} />}
    </span>
  ),
}))

export function ColorSection({ recipe, disabled, change, commit }: SectionProps) {
  const { color } = recipe
  const set = (part: Partial<Recipe['color']>, transient?: boolean) =>
    change((now) => ({ ...now, color: { ...now.color, ...part } }), transient)
  const setAccent = (accent: string | undefined, transient?: boolean) =>
    change((now) => {
      const { accent: _, ...rest } = now.color
      return { ...now, color: accent === undefined ? rest : { ...rest, accent } }
    }, transient)
  const applyPalette = (id: string) =>
    change((now) => {
      const { background, ink, accent } = paletteList.find((each) => each.id === id)!
      const { mode, count } = now.color
      return { ...now, color: { mode, count, background, ink, ...(accent && { accent }) } }
    })

  return (
    <div className="flex flex-col gap-4">
      <SelectSetting label="Colors" value={color.mode} options={modes} disabled={disabled} onChange={(mode) => set({ mode: mode as ColorMode })} />
      {color.mode === 'palette' && (
        <SelectSetting label="Palette" value={paletteOf(recipe)?.id ?? ''} options={paletteOptions} disabled={disabled} onChange={applyPalette} />
      )}
      {color.mode === 'photo-palette' && (
        <NumberSetting
          label="Detected colors"
          value={color.count}
          initial={8}
          min={2}
          max={16}
          step={1}
          integer
          disabled={disabled}
          onChange={(count, transient) => set({ count }, transient)}
          onCommit={commit}
        />
      )}
      <ColorSetting label="Background" value={color.background} disabled={disabled} onChange={(background, transient) => set({ background }, transient)} onCommit={commit} />
      {color.mode === 'palette' && (
        <>
          <ColorSetting label="Ink" value={color.ink} disabled={disabled} onChange={(ink, transient) => set({ ink }, transient)} onCommit={commit} />
          <SwitchSetting label="Accent color" checked={color.accent !== undefined} disabled={disabled} onChange={(on) => setAccent(on ? color.ink : undefined)} />
          <Reveal value={color.accent}>
            {(accent) => <ColorSetting label="Accent" value={accent} disabled={disabled} onChange={setAccent} onCommit={commit} />}
          </Reveal>
        </>
      )}
    </div>
  )
}
