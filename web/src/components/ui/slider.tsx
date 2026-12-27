import { Slider as SliderPrimitive } from "@base-ui/react/slider"
import { cn } from "cn"

/** A slider over one value. */
function Slider({
  className,
  label,
  ...props
}: SliderPrimitive.Root.Props & { label: string }) {
  return (
    <SliderPrimitive.Root
      className={cn("data-horizontal:w-full data-vertical:h-full", className)}
      data-slot="slider"
      thumbAlignment="edge"
      {...props}
    >
      <SliderPrimitive.Control className="group/slider relative flex h-6 w-full cursor-pointer pointer-coarse:h-11 touch-none items-center select-none data-disabled:opacity-50 data-vertical:h-full data-vertical:min-h-40 data-vertical:w-auto data-vertical:flex-col">
        <SliderPrimitive.Track
          data-slot="slider-track"
          className="relative grow overflow-hidden rounded-full bg-muted select-none data-horizontal:h-[3px] data-horizontal:w-full data-vertical:h-full data-vertical:w-1"
        >
          <SliderPrimitive.Indicator
            data-slot="slider-range"
            className="bg-foreground select-none data-horizontal:h-full data-vertical:w-full"
          />
        </SliderPrimitive.Track>
        <SliderPrimitive.Thumb
          data-slot="slider-thumb"
          aria-label={label}
          className="relative block size-3 shrink-0 rounded-full bg-foreground opacity-0 transition-opacity select-none after:absolute after:-inset-2 group-hover/slider:opacity-100 data-dragging:opacity-100 has-focus-visible:opacity-100 disabled:pointer-events-none pointer-coarse:size-4 pointer-coarse:opacity-100"
        />
      </SliderPrimitive.Control>
    </SliderPrimitive.Root>
  )
}

export { Slider }
