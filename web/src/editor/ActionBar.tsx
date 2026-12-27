import type { ComponentProps } from 'react'

/**
 * The bar under the artwork. The actions on the photo, the crop and the brush take turns in it, so
 * that nothing moves when one replaces another.
 */
export function ActionBar({ className = '', ...props }: ComponentProps<'div'>) {
  return (
    <div
      data-testid="bar"
      data-slide="center"
      className={`flex max-w-[calc(100%-1rem)] items-center gap-1 self-center rounded-lg border bg-background p-1.5 shadow-lg medium:gap-0.5 ${className}`}
      {...props}
    />
  )
}
