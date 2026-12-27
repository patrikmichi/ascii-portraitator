import type { ReactNode } from 'react'

/** Settings that belong together, parted from the next by a line across the panel. */
export function Group({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-3 border-b px-4 py-4 last:border-b-0">
      {title && <h4 className="text-xs font-medium">{title}</h4>}
      {children}
    </div>
  )
}
