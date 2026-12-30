import { CirclePlayIcon, ContrastIcon, CropIcon, LayersIcon, PaletteIcon, ScissorsIcon, ShapesIcon, SparklesIcon, type LucideIcon } from 'lucide-react'
import { TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { sections, type Section } from './sections'

export const sectionName: Record<Section, string> = {
  style: 'Style',
  layers: 'Layers',
  colors: 'Colors',
  effects: 'Effects',
  animation: 'Animation',
  photo: 'Photo',
  cutout: 'Cutout',
  crop: 'Crop',
}

const icons: Record<Section, LucideIcon> = {
  style: ShapesIcon,
  layers: LayersIcon,
  colors: PaletteIcon,
  effects: SparklesIcon,
  animation: CirclePlayIcon,
  photo: ContrastIcon,
  cutout: ScissorsIcon,
  crop: CropIcon,
}

/** The icons that choose a section; `effects` says how many effects are on. */
export function Rail({ effects }: { effects: number }) {
  return (
    <TabsList
      aria-label="Settings sections"
      className="w-(--rail) shrink-0 flex-col gap-1 border-r pt-2 narrow:w-full narrow:flex-row narrow:justify-around narrow:border-r-0 narrow:border-b narrow:py-1"
    >
      {sections.map((section) => {
        const Icon = icons[section]
        const count = section === 'effects' && effects > 0 ? effects : undefined
        return (
          <Tooltip key={section}>
            <TooltipTrigger
              render={
                <TabsTrigger
                  value={section}
                  aria-label={count ? `${sectionName[section]}, ${count} on` : sectionName[section]}
                  className="relative size-10 min-h-0 rounded-lg border border-transparent hover:bg-muted aria-selected:border-foreground pointer-coarse:size-11 short:size-9"
                />
              }
            >
              <Icon />
              {count && (
                <span aria-hidden="true" className="absolute top-0.5 right-0.5 flex size-3.5 items-center justify-center rounded-full bg-primary font-mono text-[0.625rem] leading-none text-primary-foreground">
                  {count}
                </span>
              )}
            </TooltipTrigger>
            <TooltipContent side="left">{sectionName[section]}</TooltipContent>
          </Tooltip>
        )
      })}
    </TabsList>
  )
}
