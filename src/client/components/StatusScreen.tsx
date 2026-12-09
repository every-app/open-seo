import type { ReactNode } from "react";
import { cn } from "cn";
import { Spinner } from "@/client/components/optic";
import { OpticFinish } from "@/client/features/optic/OpticFinish";

const WIDTHS = {
  sm: "max-w-xs",
  md: "max-w-lg",
};

/**
 * A state that fills the page: a spinner while the app finalizes or
 * redirects, or a failure. It centers its content and scrolls when
 * the content is taller than the page.
 */
export function StatusScreen({
  logo = false,
  title,
  description,
  pending = false,
  children,
  footer,
  size = "md",
}: {
  /** Show the OpenSEO logo, for screens outside the app shell. */
  logo?: boolean;
  title?: ReactNode;
  description?: ReactNode;
  /** Show a spinner below the title. */
  pending?: boolean;
  /** Content below the text, such as an ErrorState. It fills the width. */
  children?: ReactNode;
  footer?: ReactNode;
  /** The width of the content: `sm` for auth screens. */
  size?: keyof typeof WIDTHS;
}) {
  return (
    // The auto-margin child centers when it fits and stays reachable when it
    // is taller than the page. Plain `justify-center` would clip the overflow.
    <div className="flex h-full w-full flex-col items-center overflow-y-auto p-4 md:p-6">
      <OpticFinish />
      <div
        className={cn(
          "m-auto flex w-full flex-col items-center gap-4",
          WIDTHS[size],
        )}
      >
        {logo ? (
          <img
            src="/transparent-logo.png"
            alt="OpenSEO"
            className="size-10 rounded-lg"
          />
        ) : null}
        {title ? (
          <h1 className="text-center text-xl font-semibold">{title}</h1>
        ) : null}
        {pending ? <Spinner label="Loading" /> : null}
        {description ? (
          <p className="text-center text-sm text-muted-foreground">
            {description}
          </p>
        ) : null}
        {children}
        {footer ? (
          <div className="text-center text-xs text-muted-foreground">
            {footer}
          </div>
        ) : null}
      </div>
    </div>
  );
}
