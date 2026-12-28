import { Tabs as TabsPrimitive } from "@base-ui/react/tabs"
import { cn } from "cn"

function Tabs({ className, ...props }: TabsPrimitive.Root.Props) {
  return <TabsPrimitive.Root data-slot="tabs" className={cn("flex min-h-0 flex-col", className)} {...props} />
}

/** `line` marks the chosen tab with a rule under it. */
function TabsList({ className, variant = "plain", ...props }: TabsPrimitive.List.Props & { variant?: "plain" | "line" }) {
  return (
    <TabsPrimitive.List
      data-slot="tabs-list"
      className={cn("flex items-center", variant === "line" && "gap-4 border-b *:-mb-px *:border-b-2 *:border-transparent *:aria-selected:border-foreground", className)}
      {...props}
    />
  )
}

function TabsTrigger({ className, ...props }: TabsPrimitive.Tab.Props) {
  return (
    <TabsPrimitive.Tab
      data-slot="tabs-trigger"
      className={cn("inline-flex min-h-(--control) items-center justify-center gap-1.5 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground aria-selected:text-foreground data-disabled:opacity-45 [&_svg]:size-4", className)}
      {...props}
    />
  )
}

function TabsContent({ className, ...props }: TabsPrimitive.Panel.Props) {
  return <TabsPrimitive.Panel data-slot="tabs-content" className={cn("min-h-0 flex-1", className)} {...props} />
}

export { Tabs, TabsContent, TabsList, TabsTrigger }
