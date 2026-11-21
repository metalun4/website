import * as React from "react"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "cn"
import { Slot } from "radix-ui"

const buttonBase = "group/button inline-flex items-center justify-center border"

const buttonVariants = cva(
  [buttonBase, "shrink-0 rounded-lg border-transparent bg-clip-padding text-sm font-medium whitespace-nowrap transition-all outline-none select-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 active:not-aria-[haspopup]:translate-y-px disabled:pointer-events-none disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20 dark:aria-invalid:border-destructive/50 dark:aria-invalid:ring-destructive/40 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4"],
  {
    variants: {
      variant: {
        default: "bg-primary text-primary-foreground hover:bg-primary/80",
        outline:
          "border-border bg-background hover:bg-surface-muted hover:text-foreground aria-expanded:bg-surface-muted aria-expanded:text-foreground dark:border-input dark:bg-input/30 dark:hover:bg-input/50",
        secondary:
          "bg-secondary text-secondary-foreground hover:bg-[color-mix(in_oklch,var(--surface-muted),var(--foreground)_5%)] aria-expanded:bg-secondary aria-expanded:text-secondary-foreground",
        ghost:
          "hover:bg-surface-muted hover:text-foreground aria-expanded:bg-surface-muted aria-expanded:text-foreground dark:hover:bg-surface-muted/50",
        destructive:
          "bg-destructive/10 text-destructive hover:bg-destructive/20 focus-visible:border-destructive/40 focus-visible:ring-destructive/20 dark:bg-destructive/20 dark:hover:bg-destructive/30 dark:focus-visible:ring-destructive/40",
        link: "text-primary underline-offset-4 hover:underline",
      },
      size: {
        default:
          "h-8 gap-1.5 px-2.5 has-data-[icon=inline-end]:pr-2 has-data-[icon=inline-start]:pl-2",
        xs: "h-6 gap-1 rounded-[min(var(--radius-md),10px)] px-2 text-xs in-data-[slot=button-group]:rounded-lg has-data-[icon=inline-end]:pr-1.5 has-data-[icon=inline-start]:pl-1.5 [&_svg:not([class*='size-'])]:size-3",
        sm: "h-7 gap-1 rounded-[min(var(--radius-md),12px)] px-2.5 text-[0.8rem] in-data-[slot=button-group]:rounded-lg has-data-[icon=inline-end]:pr-1.5 has-data-[icon=inline-start]:pl-1.5 [&_svg:not([class*='size-'])]:size-3.5",
        lg: "h-9 gap-1.5 px-2.5 has-data-[icon=inline-end]:pr-2 has-data-[icon=inline-start]:pl-2",
        icon: "size-8",
        "icon-xs":
          "size-6 rounded-[min(var(--radius-md),10px)] in-data-[slot=button-group]:rounded-lg [&_svg:not([class*='size-'])]:size-3",
        "icon-sm":
          "size-7 rounded-[min(var(--radius-md),12px)] in-data-[slot=button-group]:rounded-lg",
        "icon-lg": "size-9",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
)

const portfolioButtonVariants = cva([buttonBase, "cursor-pointer"], {
  variants: {
    variant: {
      default: "border-transparent bg-primary text-primary-foreground [&:not(:disabled):hover]:bg-foreground",
      outline: "border-border bg-surface [&:not(:disabled):hover]:border-subtle [&:not(:disabled):hover]:bg-surface-muted",
      quiet: "min-h-[44px] gap-[8px] rounded-[8px] border-border bg-surface px-[12px] py-[8px] text-xs/[1.5] text-muted [&:hover]:border-accent [&:hover]:text-accent disabled:cursor-wait",
    },
  },
  compoundVariants: [
    {
      variant: ["default", "outline"],
      class: "min-h-12 gap-2.5 rounded-lg px-4 py-3 text-sm/6 font-medium transition-[background-color,color,border-color] duration-150 ease-[ease] motion-reduce:transition-none disabled:cursor-not-allowed disabled:border-border disabled:bg-surface-muted disabled:text-subtle",
    },
  ],
  defaultVariants: { variant: "default" },
})

type ButtonProps = React.ComponentProps<"button"> & { asChild?: boolean } & (
  | (VariantProps<typeof buttonVariants> & { appearance?: "standard" })
  | (VariantProps<typeof portfolioButtonVariants> & { appearance: "portfolio"; size?: never })
)

function Button({
  appearance,
  className,
  variant,
  size,
  asChild = false,
  ...props
}: ButtonProps) {
  const Comp = asChild ? Slot.Root : "button"
  const classes = appearance === "portfolio"
    ? portfolioButtonVariants({ variant, className })
    : buttonVariants({ variant, size, className })

  return (
    <Comp
      data-slot="button"
      data-variant={variant === undefined ? "default" : variant}
      data-size={size === undefined ? "default" : size}
      className={cn(classes)}
      {...props}
    />
  )
}

export { Button, buttonVariants, portfolioButtonVariants }
