import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import type { SectionProps } from '../inspector/context'
import type { contrastProblem } from './contrast'

interface Props {
  problem: ReturnType<typeof contrastProblem>
  change: SectionProps['change']
}

/** Says that the artwork is hard to make out against its background, with the way out if there is one. */
export function ContrastNotice({ problem, change }: Props) {
  if (!problem) return null
  const { fix } = problem
  return (
    <Alert role="status">
      <AlertDescription className="flex flex-col items-start gap-2 text-xs">
        The artwork is hard to see against this background.
        {fix && (
          <Button variant="outline" onClick={() => change(fix)}>
            Raise contrast
          </Button>
        )}
      </AlertDescription>
    </Alert>
  )
}
