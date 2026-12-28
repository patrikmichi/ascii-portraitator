import { Combobox as ComboboxPrimitive } from "@base-ui/react/combobox"
import { cn } from "cn"
import { CheckIcon, ChevronDownIcon, SearchIcon } from "lucide-react"

const Combobox = ComboboxPrimitive.Root
const ComboboxGroup = ComboboxPrimitive.Group
const ComboboxCollection = ComboboxPrimitive.Collection

/** The field, which looks like a select's. */
function ComboboxTrigger({ className, children, ...props }: ComboboxPrimitive.Trigger.Props) {
  return (
    <ComboboxPrimitive.Trigger
      data-slot="combobox-trigger"
      className={cn("flex h-8 min-w-0 items-center justify-between gap-1.5 rounded-lg border border-transparent bg-muted pr-2 pl-2.5 text-sm whitespace-nowrap transition-colors hover:border-input focus-visible:border-input aria-expanded:border-input data-disabled:opacity-50 pointer-coarse:h-11", className)}
      {...props}
    >
      <span className="truncate">{children}</span>
      <ChevronDownIcon className="size-4 shrink-0 text-muted-foreground" />
    </ComboboxPrimitive.Trigger>
  )
}

/** The list under its search field. */
function ComboboxContent({ children, search, ...props }: ComboboxPrimitive.Popup.Props & { search: string }) {
  return (
    <ComboboxPrimitive.Portal>
      <ComboboxPrimitive.Positioner className="isolate z-50" align="end" sideOffset={4}>
        <ComboboxPrimitive.Popup
          data-slot="combobox-content"
          className="flex max-h-[min(24rem,var(--available-height))] w-56 origin-(--transform-origin) flex-col overflow-hidden rounded-lg bg-popover text-popover-foreground shadow-md ring-1 ring-foreground/10 duration-150 data-open:animate-in data-open:fade-in-0 data-closed:animate-out data-closed:fade-out-0"
          {...props}
        >
          <div className="flex shrink-0 items-center gap-2 border-b px-2.5">
            <SearchIcon className="size-4 shrink-0 text-muted-foreground" />
            <ComboboxPrimitive.Input placeholder={search} aria-label={search} className="h-9 min-w-0 flex-1 bg-transparent text-sm outline-none! placeholder:text-muted-foreground" />
          </div>
          <ComboboxPrimitive.Empty className="px-3 py-2 text-sm text-muted-foreground empty:hidden">Nothing found.</ComboboxPrimitive.Empty>
          <ComboboxPrimitive.List className="min-h-0 flex-1 scroll-py-1 overflow-y-auto p-1 data-empty:hidden">{children as React.ReactNode}</ComboboxPrimitive.List>
        </ComboboxPrimitive.Popup>
      </ComboboxPrimitive.Positioner>
    </ComboboxPrimitive.Portal>
  )
}

function ComboboxList({ children }: { children: React.ComponentProps<typeof ComboboxPrimitive.Collection>["children"] }) {
  return <ComboboxPrimitive.Collection>{children}</ComboboxPrimitive.Collection>
}

function ComboboxLabel({ className, ...props }: ComboboxPrimitive.GroupLabel.Props) {
  return <ComboboxPrimitive.GroupLabel className={cn("px-2 pt-2 pb-1 text-xs text-muted-foreground", className)} {...props} />
}

function ComboboxItem({ className, children, ...props }: ComboboxPrimitive.Item.Props) {
  return (
    <ComboboxPrimitive.Item
      data-slot="combobox-item"
      className={cn("relative flex min-h-(--control) cursor-default items-center gap-2 rounded-md pr-8 pl-2 text-sm outline-hidden select-none data-highlighted:bg-accent", className)}
      {...props}
    >
      {children}
      <ComboboxPrimitive.ItemIndicator className="absolute right-2 flex size-4 items-center justify-center">
        <CheckIcon className="size-4" />
      </ComboboxPrimitive.ItemIndicator>
    </ComboboxPrimitive.Item>
  )
}

export { Combobox, ComboboxCollection, ComboboxContent, ComboboxGroup, ComboboxItem, ComboboxLabel, ComboboxList, ComboboxTrigger }
