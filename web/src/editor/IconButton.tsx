import type { ComponentProps, ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'

/** A button that shows an icon alone, named by its label and a tooltip. */
export function IconButton({
  label,
  hint = label,
  children,
  variant = 'ghost',
  size = 'icon',
  leaves = false,
  ...props
}: ComponentProps<typeof Button> & { label: string; hint?: string; leaves?: boolean; children: ReactNode }) {
  return (
    <Tooltip
      onOpenChange={(open, details) => {
        // Focus that was handed to the button is not the user asking what it does.
        const handed = details.reason === 'trigger-focus' && (details.event.target as HTMLElement).dataset.quiet !== undefined
        if (open && handed) details.cancel()
      }}
    >
      <TooltipTrigger render={<Button variant={variant} size={size} aria-label={label} {...props} />}>
        {children}
      </TooltipTrigger>
      {/* One whose button leaves when pressed goes at once, not fading over what takes its place. */}
      <TooltipContent className={leaves ? 'data-closed:animate-none' : ''}>{hint}</TooltipContent>
    </Tooltip>
  )
}
