import { Radio as RadioPrimitive } from "@base-ui/react/radio"
import { RadioGroup as RadioGroupPrimitive } from "@base-ui/react/radio-group"
import { cn } from "cn"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { CheckIcon } from "lucide-react"
import { useId, useRef } from "react"
import { isCut } from "@/lib/tooltipGuard"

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
  detail,
  tooltip = label,
  ...props
}: RadioPrimitive.Root.Props & { label: string; detail?: string; tooltip?: string }) {
  // The name under the picture names the choice, and the line below it only describes it.
  const id = useId()
  const name = useRef<HTMLSpanElement>(null)
  return (
    // The name is printed under the picture, so a tooltip is wanted only where part of it is missing.
    <Tooltip onOpenChange={(open, details) => open && !isCut(label, tooltip, name.current!) && details.cancel()}>
      <TooltipTrigger
        render={
          <RadioPrimitive.Root
            data-slot="radio-group-card"
            nativeButton
            render={<button type="button" />}
            aria-labelledby={`${id}name`}
            aria-describedby={detail ? `${id}detail` : undefined}
            className={cn(
              "group/card flex w-full min-w-0 flex-col gap-1.5 rounded-xl p-1 text-left transition-colors hover:bg-accent active:bg-border data-disabled:opacity-45",
              className
            )}
            {...props}
          >
            <span className="relative block aspect-square w-full overflow-hidden rounded-[0.625rem] bg-muted ring-foreground group-data-checked/card:ring-2">
              {children}
              <RadioPrimitive.Indicator className="absolute top-1.5 left-1.5 flex size-5 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-sm">
                <CheckIcon className="size-3.5" />
              </RadioPrimitive.Indicator>
            </span>
            <span ref={name} id={`${id}name`} className="line-clamp-2 w-full px-0.5 text-xs leading-4 break-words group-data-checked/card:font-medium">
              {label}
            </span>
            {detail && <span id={`${id}detail`} className="-mt-1 w-full truncate px-0.5 text-[0.6875rem] leading-4 text-muted-foreground narrow:hidden">{detail}</span>}
          </RadioPrimitive.Root>
        }
      />
      <TooltipContent>{tooltip}</TooltipContent>
    </Tooltip>
  )
}

/** A choice shown as its color. */
function RadioGroupSwatch({
  className,
  label,
  color,
  ...props
}: RadioPrimitive.Root.Props & { label: string; color: string }) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <RadioPrimitive.Root
            data-slot="radio-group-swatch"
            nativeButton
            render={<button type="button" />}
            aria-label={label}
            className={cn(
              "size-(--control) shrink-0 rounded-full border border-foreground/20 outline-offset-2 data-checked:outline-2 data-checked:outline-foreground data-disabled:opacity-45",
              className
            )}
            style={{ background: color }}
            {...props}
          />
        }
      />
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  )
}

export { RadioGroup, RadioGroupCard, RadioGroupSwatch }
