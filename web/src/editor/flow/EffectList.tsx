import { Button } from '@/components/ui/button'
import { ScrollArea } from '@/components/ui/scroll-area'
import { registry } from '../../effects'
import { needsMask } from '../catalog'
import { effectType } from './drag'

/** Every effect, to be dragged onto a branch or pressed for the selected one. */
export function EffectList({ cutout, onAdd }: { cutout: boolean; onAdd(effect: string): void }) {
  return (
    <ScrollArea className="min-h-0 flex-1">
      <ul aria-label="Effects" className="flex flex-col gap-0.5 px-2 pt-2 pb-4">
        {registry.post
          .filter(({ id }) => cutout || !needsMask(id))
          .map(({ id, label }) => (
            <li key={id}>
              <Button
                variant="ghost"
                className="w-full justify-start font-normal"
                draggable
                onDragStart={(event) => event.dataTransfer.setData(effectType, id)}
                onClick={() => onAdd(id)}
              >
                {label}
              </Button>
            </li>
          ))}
      </ul>
    </ScrollArea>
  )
}
