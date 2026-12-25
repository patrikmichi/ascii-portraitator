import { memo, useState, type ReactNode } from 'react'
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from '@/components/ui/accordion'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { useMedia } from '@/lib/media'
import { adjustSummary, colorSummary, effectsSummary, styleById } from '../catalog'
import { AdjustSection } from './AdjustSection'
import { ColorSection } from './ColorSection'
import type { SectionProps } from './context'
import { EffectsSection } from './EffectsSection'
import { StyleSection } from './StyleSection'

interface Props extends SectionProps {
  faces: number | undefined
  /** Why the style's settings cannot be drawn. */
  styleError: string | undefined
}

interface Section {
  id: string
  title: string
  /** The name in the small-screen section bar. */
  short: string
  summary: string
  content: ReactNode
}

export const Inspector = memo(function Inspector({ faces, styleError, ...props }: Props) {
  const { recipe } = props
  const narrow = useMedia('(width < 43.75rem)')
  const [open, setOpen] = useState<unknown[]>(['style'])
  const [tab, setTab] = useState('style')

  const sections: Section[] = [
    {
      id: 'style',
      title: 'Style',
      short: 'Style',
      summary: styleById(recipe.style.id).label,
      content: <StyleSection {...props} error={styleError} />,
    },
    { id: 'color', title: 'Color', short: 'Color', summary: colorSummary(recipe), content: <ColorSection {...props} /> },
    { id: 'effects', title: 'Effects', short: 'Effects', summary: effectsSummary(recipe), content: <EffectsSection {...props} /> },
    {
      id: 'adjust',
      title: 'Photo adjustments',
      short: 'Adjust',
      summary: adjustSummary(recipe),
      content: <AdjustSection {...props} faces={faces} />,
    },
  ]

  if (narrow) {
    return (
      <Tabs value={tab} onValueChange={(value) => setTab(value as string)} className="h-full min-h-0 gap-0">
        <TabsList variant="line" className="w-full shrink-0 border-b px-2">
          {sections.map((section) => (
            <TabsTrigger key={section.id} value={section.id}>
              {section.short}
            </TabsTrigger>
          ))}
        </TabsList>
        {sections.map((section) => (
          <TabsContent key={section.id} value={section.id} className="min-h-0 overflow-x-hidden overflow-y-auto p-4">
            {section.content}
          </TabsContent>
        ))}
      </Tabs>
    )
  }

  return (
    <ScrollArea className="h-full">
      <Accordion multiple value={open} onValueChange={setOpen} className="px-4">
        {sections.map((section) => (
          <AccordionItem key={section.id} value={section.id}>
            <AccordionTrigger className="min-h-13">
              <span className="flex min-w-0 items-baseline gap-2">
                <span className="shrink-0">{section.title}</span>
                <span className="truncate text-xs font-normal text-muted-foreground">
                  <span aria-hidden="true">· </span>
                  {section.summary}
                </span>
              </span>
            </AccordionTrigger>
            <AccordionContent>{section.content}</AccordionContent>
          </AccordionItem>
        ))}
      </Accordion>
    </ScrollArea>
  )
})
