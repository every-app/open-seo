import type { ButtonHTMLAttributes, ReactNode } from "react";
import { cn } from "cn";
import { Spinner } from "./controls";

export type BtnVariant =
  | "primary"
  | "secondary"
  | "quiet"
  | "danger"
  | "destroy";
export type BtnSize = "sm" | "md" | "lg";

/**
 * The Optic button classes. `danger` is a secondary button with red text, for
 * the button that opens a destructive confirmation; `destroy` is the solid red
 * button that confirms it.
 */
export function btnClass(variant: BtnVariant = "secondary", size?: BtnSize) {
  return cn(
    "o-btn",
    variant === "primary" && "o-btn-primary",
    (variant === "secondary" || variant === "danger") && "o-btn-secondary",
    variant === "quiet" && "o-btn-quiet",
    variant === "danger" && "o-btn-danger",
    variant === "destroy" && "o-btn-destroy",
    size === "sm" && "o-sm",
    size === "lg" && "o-lg",
  );
}

/** An Optic button. While `pending`, a spinner replaces the icon and clicks stop. */
export function Btn({
  variant = "secondary",
  size,
  pending = false,
  icon,
  className,
  disabled,
  children,
  type = "button",
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: BtnVariant;
  size?: BtnSize;
  pending?: boolean;
  icon?: ReactNode;
}) {
  return (
    <button
      type={type}
      className={cn(btnClass(variant, size), className)}
      disabled={disabled || pending}
      aria-busy={pending || undefined}
      {...props}
    >
      {pending ? <Spinner size="xs" /> : icon}
      {children}
    </button>
  );
}
