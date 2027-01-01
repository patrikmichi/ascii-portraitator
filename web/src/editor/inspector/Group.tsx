import { createContext, useContext, type ReactNode } from 'react'

/** The level of a group's title, which follows the title of the panel that holds it. */
export const GroupHeading = createContext<'h3' | 'h4'>('h4')

/** Settings that belong together, parted from the next by a line across the panel. */
export function Group({ title, children }: { title?: string; children: ReactNode }) {
  const Heading = useContext(GroupHeading)
  return (
    <div className="flex flex-col gap-3 border-b px-4 py-4 last:border-b-0">
      {title && <Heading className="text-xs font-medium">{title}</Heading>}
      {children}
    </div>
  )
}
