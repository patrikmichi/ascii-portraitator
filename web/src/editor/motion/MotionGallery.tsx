import { BanIcon } from 'lucide-react'
import { useState } from 'react'
import { RadioGroup, RadioGroupCard } from '@/components/ui/radio-group'
import type { Recipe } from '../../engine'
import { motions } from '../../looks'
import type { EditorPhoto } from '../photo'
import { reducedMotion } from './clock'
import { MotionPicture } from './MotionPicture'
import { moves, readyMade } from './recipe'

const none = 'none'

interface Props {
  photo: EditorPhoto | undefined
  recipe: Recipe
  /** The id of the look the settings started from. */
  source: string
  disabled: boolean
  /** Without an id the picture stands still. */
  onChoose(id: string | undefined): void
}

export function MotionGallery({ photo, recipe, source, disabled, onChoose }: Props) {
  const [hovered, setHovered] = useState<string>()
  const [focused, setFocused] = useState<string>()
  const chosen = moves(recipe) ? (readyMade(recipe, source)?.id ?? '') : none
  const choose = (id: string) => onChoose(id === none ? undefined : id)
  const card = (id: string) => ({
    value: id,
    disabled,
    // Choosing the chosen one again puts its settings back.
    onClick: () => chosen === id && choose(id),
    onKeyDown: (event: React.KeyboardEvent<HTMLElement>) => event.key === 'Enter' && event.currentTarget.click(),
  })
  return (
    <RadioGroup aria-label="Ready-made motions" className="grid-cols-2 gap-x-0.5 gap-y-1 px-2 py-2 narrow:grid-cols-4" value={chosen} onValueChange={(id) => choose(id as string)}>
      <RadioGroupCard {...card(none)} label="None">
        <span className="flex size-full items-center justify-center text-muted-foreground">
          <BanIcon />
        </span>
      </RadioGroupCard>
      {motions.map((look) => (
        <div
          key={look.id}
          className="min-w-0"
          onPointerEnter={() => setHovered(look.id)}
          onPointerLeave={() => setHovered(undefined)}
          onFocus={() => setFocused(look.id)}
          onBlur={() => setFocused(undefined)}
        >
          <RadioGroupCard {...card(look.id)} label={look.name}>
            <MotionPicture photo={photo} look={look} playing={!reducedMotion() && (hovered ?? focused) === look.id} />
          </RadioGroupCard>
        </div>
      ))}
    </RadioGroup>
  )
}
