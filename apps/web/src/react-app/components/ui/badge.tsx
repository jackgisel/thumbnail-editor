import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const badgeVariants = cva(
  "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium leading-4 whitespace-nowrap",
  {
    variants: {
      variant: {
        default: "bg-slate-800 text-slate-200",
        accent: "bg-sky-500/15 text-sky-300",
        warning: "bg-amber-500/15 text-amber-300",
        danger: "bg-rose-500/15 text-rose-300",
        success: "bg-emerald-500/15 text-emerald-300",
        solid: "bg-slate-950/80 text-slate-100 backdrop-blur",
      },
    },
    defaultVariants: { variant: "default" },
  },
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLSpanElement>,
    VariantProps<typeof badgeVariants> {}

export function Badge({ className, variant, ...props }: BadgeProps) {
  return <span className={cn(badgeVariants({ variant }), className)} {...props} />;
}
