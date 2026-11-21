import type { ComponentProps } from "react";
import { cn } from "cn";
import { Button } from "@/components/ui/button";

const surface = "bg-surface text-foreground [&:not(:disabled):hover]:bg-surface-muted [&:not(:disabled):hover]:text-accent";
const buttonStyles = {
  outline: `${surface} border-border focus-visible:border-border disabled:text-subtle`,
  primary: "bg-accent text-background focus-visible:border-transparent disabled:bg-surface-emphasis disabled:text-muted [&:not(:disabled):hover]:bg-foreground [&:not(:disabled):hover]:text-background",
  icon: `${surface} size-[44px] border-0`,
};

type PharmacyButtonProps = Omit<ComponentProps<typeof Button>, "appearance" | "size" | "variant"> & {
  variant?: keyof typeof buttonStyles;
};

export function PharmacyButton({ className, variant = "outline", ...props }: PharmacyButtonProps) {
  return (
    <Button
      variant={null}
      size={null}
      className={cn(
        "min-h-[44px] rounded-[8px] transition-none focus-visible:ring-0 active:not-aria-[haspopup]:translate-y-0 disabled:pointer-events-auto disabled:opacity-100",
        variant !== "icon" && "shrink gap-[.4rem] bg-clip-border px-[.7rem] py-[.4rem] text-[.8125rem] leading-[inherit] whitespace-normal select-auto",
        buttonStyles[variant],
        className,
      )}
      {...props}
    />
  );
}
