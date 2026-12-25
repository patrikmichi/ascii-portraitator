import { Radio as RadioPrimitive } from "@base-ui/react/radio"
import { RadioGroup as RadioGroupPrimitive } from "@base-ui/react/radio-group"
import { cn } from "cn"
import { CheckIcon } from "lucide-react"

function RadioGroup({ className, ...props }: RadioGroupPrimitive.Props) {
  return (
    <RadioGroupPrimitive
      data-slot="radio-group"
      className={cn("grid w-full gap-2", className)}
      {...props}
    />
  )
}

/** A choice shown as a picture with its name under it. */
function RadioGroupCard({
  className,
  children,
  label,
  ...props
}: RadioPrimitive.Root.Props & { label: string }) {
  return (
    <RadioPrimitive.Root
      data-slot="radio-group-card"
      nativeButton
      render={<button type="button" />}
      title={label}
      className={cn(
        "group/card flex min-w-0 flex-col gap-1.5 rounded-lg p-1 text-left transition-colors hover:bg-accent active:bg-border data-disabled:opacity-45",
        className
      )}
      {...props}
    >
      <span className="relative block aspect-square w-full overflow-hidden rounded-md bg-muted ring-foreground group-data-checked/card:ring-2">
        {children}
        <RadioPrimitive.Indicator className="absolute top-1 right-1 flex size-5 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-sm">
          <CheckIcon className="size-3.5" />
        </RadioPrimitive.Indicator>
      </span>
      <span className="line-clamp-2 w-full px-0.5 text-xs leading-4 break-words text-muted-foreground group-data-checked/card:text-foreground">
        {label}
      </span>
    </RadioPrimitive.Root>
  )
}

export { RadioGroup, RadioGroupCard }
