import { useState } from 'react'
import { missingLetters, textFontById, textFonts, type Text, type TextFontId, type TextWeight } from '../../engine'
import { ColorSetting, LookColors } from '../inspector/ColorSetting'
import { Field } from '../inspector/Field'
import { Group } from '../inspector/Group'
import { NumberSetting } from '../inspector/NumberSetting'
import { SelectSetting } from '../inspector/SelectSetting'
import { useDragged } from '../inspector/useDragged'
import { changedText, textsOf, typed } from '../text/texts'
import { useTextFonts } from '../text/useTextFonts'
import { sectionProps, useBranch } from './context'
import type { FlowNode } from './graph'
import { NodeCard } from './NodeCard'
import { NodeItems } from './NodeItems'

export function TextNode({ node }: { node: FlowNode & { type: 'text' } }) {
  const { flow, recipe, name } = useBranch(node.branch)
  const { text, index } = node
  const { change, commit, disabled } = sectionProps(flow, recipe, node.branch)
  const set = (part: Partial<Text>, transient?: boolean) => change((now) => changedText(now, index, part), transient)
  // Typing is one step, which ends when the field is left.
  const words = useDragged(text.content, (content: string) => set({ content }, true), commit)
  const [refused, setRefused] = useState<string[]>([])
  const font = useTextFonts([text])(text)
  const missing = [...new Set([...refused, ...(font ? missingLetters(words.value, font) : [])])]
  const face = textFontById(text.font)
  const { background, ink, accent } = recipe.color
  return (
    <NodeCard title={textsOf(recipe).length > 1 ? `Text ${index + 1}` : 'Text'} branch={{ id: node.branch, name }} input output menu={<NodeItems node={node} label="Delete text" />}>
      <LookColors value={accent ? [background, ink, accent] : [background, ink]}>
        <Group>
          <Field label="Words" disabled={disabled} error={missing.length ? `${face.label} has no ${missing.map((letter) => JSON.stringify(letter)).join(', ')}.` : undefined}>
            {(ids) => (
              <textarea
                aria-labelledby={ids.label}
                aria-describedby={ids.error}
                rows={Math.min(5, Math.max(2, words.value.split('\n').length))}
                className="w-full resize-none rounded-lg border border-input bg-transparent px-2.5 py-1.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30"
                disabled={disabled}
                value={words.value}
                onChange={(event) => {
                  const next = typed(event.target.value)
                  setRefused(next.refused)
                  words.change(next.content)
                }}
                onBlur={() => words.commit()}
              />
            )}
          </Field>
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
          <NumberSetting
            label="Text size"
            unit={{ suffix: '%', scale: 100 }}
            value={text.size}
            initial={0.1}
            min={0.01}
            max={1}
            step={0.01}
            disabled={disabled}
            onChange={(size, transient) => set({ size }, transient)}
            onCommit={commit}
          />
          <ColorSetting label="Text color" value={text.color} disabled={disabled} onChange={(color, transient) => set({ color }, transient)} onCommit={commit} />
        </Group>
      </LookColors>
    </NodeCard>
  )
}
