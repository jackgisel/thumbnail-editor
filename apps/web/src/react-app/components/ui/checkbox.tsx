import * as React from "react";
import { cn } from "@/lib/utils";

/** Native checkbox in the theme's primary color. */
export const Checkbox = React.forwardRef<HTMLInputElement, Omit<React.InputHTMLAttributes<HTMLInputElement>, "type">>(
  ({ className, ...props }, ref) => (
    <input ref={ref} type="checkbox" className={cn("size-6 shrink-0 accent-[color:var(--color-primary)]", className)} {...props} />
  ),
);
Checkbox.displayName = "Checkbox";
