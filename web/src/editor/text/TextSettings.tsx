import { useEffect, useRef, useState } from 'react'
import { Switch } from '@/components/ui/switch'
import { blends, missingLetters, textFontById, textFonts, type Blend, type Text, type TextFontId, type TextWeight } from '../../engine'
import { ColorSetting } from '../inspector/ColorSetting'
import type { SectionProps } from '../inspector/context'
import { Field } from '../inspector/Field'
import { Group } from '../inspector/Group'
import { NumberSetting } from '../inspector/NumberSetting'
import { SelectSetting } from '../inspector/SelectSetting'
import { showInPanel } from '../inspector/showInPanel'
import { useDragged } from '../inspector/useDragged'
import { blendOptions } from '../layers/blends'
import { raisedSize, reads } from './readable'
import { changedText, typed } from './texts'
import { useTextFonts } from './useTextFonts'

/** The id of the field of the words, which Enter on a text leads to. */
export const contentField = 'text-content'

/** Shares, shown as percentages: of the picture's shorter side, or of the text's size. */
const share = { suffix: '%', scale: 100 }
const degrees = { suffix: '°', scale: 1 }
const times = { suffix: '', scale: 1 }

interface Props extends Pick<SectionProps, 'recipe' | 'cutout' | 'change' | 'commit' | 'disabled'> {
  /** The picture's width over its height. */
  shape: number
  index: number
  text: Text
}

export function TextSettings({ index, text, shape, recipe, cutout, disabled, change, commit }: Props) {
  const set = (part: Partial<Text>, transient?: boolean) => change((now) => changedText(now, index, part), transient)
  // Typing is one step, which ends when the field is left.
  const words = useDragged(text.content, (content: string) => set({ content }, true), commit)
  const [refused, setRefused] = useState<string[]>([])
  const field = useRef<HTMLTextAreaElement>(null)
  // A panel as low as a phone's would show the field cut off. It is laid out a frame after it is opened.
  useEffect(() => {
    const frame = requestAnimationFrame(() => showInPanel(field.current!))
    return () => cancelAnimationFrame(frame)
  }, [])
  const font = useTextFonts([text])(text)
  // Drawn in cells, a small text would not be read, so it grows in the same step, for which its font is needed.
  const [joining, setJoining] = useState(false)
  useEffect(() => {
    if (!joining || !font) return
    setJoining(false)
    set({ into: true, size: raisedSize(recipe, text, shape, cutout, font) })
  }, [joining, font])
  const missing = [...new Set([...refused, ...(font ? missingLetters(words.value, font) : [])])]
  const face = textFontById(text.font)
  const weights = Object.keys(face.files).map(Number) as TextWeight[]
  const slider = (label: string, key: 'size' | 'lineHeight' | 'letterSpacing' | 'rotation' | 'opacity', initial: number, min: number, max: number, unit = share) => (
    <NumberSetting
      label={label}
      unit={unit}
      value={text[key]}
      initial={initial}
      min={min}
      max={max}
      step={key === 'rotation' ? 1 : 0.01}
      disabled={disabled}
      onChange={(value, transient) => set({ [key]: value }, transient)}
      onCommit={commit}
    />
  )
  const color = (label: string, value: string, apply: (value: string) => Partial<Text>) => (
    <ColorSetting label={label} value={value} disabled={disabled} onChange={(next, transient) => set(apply(next), transient)} onCommit={commit} />
  )
  return (
    <>
      <Group>
        <Field label="Words" disabled={disabled} error={missing.length ? `${face.label} has no ${missing.map((letter) => JSON.stringify(letter)).join(', ')}.` : undefined}>
          {(ids) => (
            <textarea
              ref={field}
              id={contentField}
              aria-labelledby={ids.label}
              aria-describedby={ids.error}
              rows={Math.min(5, Math.max(2, words.value.split('\n').length))}
              className="w-full resize-none rounded-lg border border-input bg-transparent px-2.5 py-1.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30 pointer-coarse:text-base"
              disabled={disabled}
              value={words.value}
              onChange={(event) => {
                const next = typed(event.target.value)
                setRefused(next.refused)
                words.change(next.content)
              }}
              onBlur={() => words.commit()}
              onKeyDown={(event) => {
                if (event.key !== 'Escape') return
                event.preventDefault()
                event.stopPropagation()
                const frame = document.querySelector<HTMLElement>('[data-text][aria-pressed="true"]')
                if (frame) frame.focus()
                else event.currentTarget.blur()
              }}
            />
          )}
        </Field>
        <SelectSetting
          label="Draw as"
          value={text.into || joining ? 'into' : 'over'}
          options={[
            { value: 'over', label: 'Plain' },
            { value: 'into', label: 'In picture style' },
          ]}
          disabled={disabled}
          onChange={(as) => {
            setJoining(as === 'into')
            if (as === 'over' && text.into) set({ into: false })
          }}
        />
        {text.into && !reads(recipe, text, shape, cutout) && (
          <p role="status" className="text-xs text-muted-foreground">
            Larger text or more detail reads better
          </p>
        )}
        <SelectSetting
          label="Font"
          value={text.font}
          options={textFonts.map(({ id, label }) => ({ value: id, label }))}
          disabled={disabled}
          onChange={(id) => {
            const offered = Object.keys(textFontById(id as TextFontId).files).map(Number) as TextWeight[]
            set({ font: id as TextFontId, weight: offered.includes(text.weight) ? text.weight : offered[0]! })
          }}
        />
        <SelectSetting
          label="Weight"
          value={String(text.weight)}
          options={weights.map((weight) => ({ value: String(weight), label: weight === 700 ? 'Bold' : 'Regular' }))}
          disabled={disabled}
          onChange={(weight) => set({ weight: Number(weight) as TextWeight })}
        />
        {slider('Text size', 'size', 0.1, 0.01, 1)}
        <SelectSetting
          label="Alignment"
          value={text.align}
          options={[
            { value: 'left', label: 'Left' },
            { value: 'center', label: 'Center' },
            { value: 'right', label: 'Right' },
          ]}
          disabled={disabled}
          onChange={(align) => set({ align: align as Text['align'] })}
        />
        {color('Text color', text.color, (value) => ({ color: value }))}
        {slider('Line height', 'lineHeight', 1.2, 0.5, 3, times)}
        {slider('Letter spacing', 'letterSpacing', 0, -0.2, 1)}
        {slider('Rotation', 'rotation', 0, -180, 180, degrees)}
      </Group>
      <Group>
        <Field
          label="Outline"
          disabled={disabled}
          value={
            <Switch
              aria-label="Outline"
              disabled={disabled}
              checked={text.outline !== undefined}
              onCheckedChange={(on) => change((now) => changedText(now, index, { outline: on ? { width: 0.04, color: '#000000' } : undefined! }))}
            />
          }
        />
        {text.outline && (
          <>
            {color('Outline color', text.outline.color, (value) => ({ outline: { ...text.outline!, color: value } }))}
            <NumberSetting
              label="Outline width"
              unit={share}
              value={text.outline.width}
              initial={0.04}
              min={0.005}
              max={0.2}
              step={0.005}
              disabled={disabled}
              onChange={(width, transient) => set({ outline: { ...text.outline!, width } }, transient)}
              onCommit={commit}
            />
          </>
        )}
        {slider('Opacity', 'opacity', 1, 0, 1)}
        <SelectSetting label="Blend mode" value={text.blend} options={blendOptions} disabled={disabled} onChange={(blend) => blends.includes(blend as Blend) && set({ blend: blend as Blend })} />
      </Group>
      <Group>
        <Field
          label="Effects on text"
          disabled={disabled || text.into}
          value={<Switch aria-label="Effects on text" disabled={disabled || text.into} checked={text.effects} onCheckedChange={(effects) => set({ effects })} />}
        />
      </Group>
    </>
  )
}
