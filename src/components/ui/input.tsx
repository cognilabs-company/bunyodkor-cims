import * as React from "react"
import { cn } from "@/lib/utils"
import { PickerInput, type PickerInputType } from "@/components/ui/date-picker"

const PICKER_TYPES = new Set<string | undefined>(["date", "time", "datetime-local"])

export interface InputProps
  extends React.InputHTMLAttributes<HTMLInputElement> {}

const Input = React.forwardRef<HTMLInputElement, InputProps>(
  ({ className, type, ...props }, ref) => {
    // Dates and times use our own calendar / time picker, not the browser's.
    if (PICKER_TYPES.has(type)) {
      return (
        <PickerInput ref={ref} type={type as PickerInputType} className={className} {...props} />
      )
    }
    return (
      <input
        type={type}
        className={cn(
          "flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm text-foreground shadow-sm transition-colors file:border-0 file:bg-transparent file:text-sm file:font-medium file:text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50",
          className
        )}
        ref={ref}
        {...props}
      />
    )
  }
)
Input.displayName = "Input"

export { Input }
