import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import type { Recipe } from '../../engine'
import type { SectionProps } from '../inspector/context'

/** Says that the artwork is hard to make out against its background, with the way out. */
export function ContrastNotice({ fix, change }: { fix: ((now: Recipe) => Recipe) | undefined; change: SectionProps['change'] }) {
  if (!fix) return null
  return (
    <Alert role="status">
      <AlertDescription className="flex flex-col items-start gap-2 text-xs">
        The artwork is hard to see against this background.
        <Button variant="outline" onClick={() => change(fix)}>
          Raise contrast
        </Button>
      </AlertDescription>
    </Alert>
  )
}
