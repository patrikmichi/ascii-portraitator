import { Slider as SliderPrimitive } from "@base-ui/react/slider"
import { cn } from "cn"

/**
 * A slider over one value. One that goes both ways is filled from where it changes nothing: its
 * zero, or the `neutral` value of a factor.
 */
function Slider({
  className,
  label,
  neutral,
  valueText,
  ...props
}: SliderPrimitive.Root.Props & { label: string; neutral?: number | undefined; valueText?: string | undefined }) {
  const { min = 0, max = 100, value } = props
  /** Where a value is, in percent of the track. */
  const at = (of: number) => ((of - min) / (max - min)) * 100
  const from = neutral ?? (min < 0 && max > 0 ? 0 : undefined)
  const zero = from !== undefined && typeof value === "number" ? at(from) : undefined
  return (
    <SliderPrimitive.Root
      className={cn("data-horizontal:w-full data-vertical:h-full", className)}
      data-slot="slider"
      {...props}
    >
      <SliderPrimitive.Control className="group/slider relative flex h-6 w-full cursor-pointer pointer-coarse:h-11 touch-none items-center select-none data-disabled:opacity-50 data-vertical:h-full data-vertical:min-h-40 data-vertical:w-auto data-vertical:flex-col">
        <SliderPrimitive.Track
          data-slot="slider-track"
          className="relative grow overflow-hidden rounded-full bg-muted select-none data-horizontal:h-[3px] data-horizontal:w-full data-vertical:h-full data-vertical:w-1"
        >
          {zero === undefined ? (
            <SliderPrimitive.Indicator
              data-slot="slider-range"
              className="bg-foreground select-none data-horizontal:h-full data-vertical:w-full"
            />
          ) : (
            <span
              data-slot="slider-range"
              className="absolute inset-y-0 bg-foreground"
              style={{ left: `${Math.min(zero, at(value as number))}%`, width: `${Math.abs(at(value as number) - zero)}%` }}
            />
          )}
        </SliderPrimitive.Track>
        <SliderPrimitive.Thumb
          data-slot="slider-thumb"
          aria-label={label}
          {...(valueText && { getAriaValueText: () => valueText })}
          className="relative block size-3 shrink-0 rounded-full bg-foreground opacity-0 transition-opacity select-none after:absolute after:-inset-2 group-hover/slider:opacity-100 data-dragging:opacity-100 has-focus-visible:opacity-100 disabled:pointer-events-none pointer-coarse:size-4 pointer-coarse:opacity-100"
        />
      </SliderPrimitive.Control>
    </SliderPrimitive.Root>
  )
}

export { Slider }
