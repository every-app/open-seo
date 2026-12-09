import type { ReactNode } from "react";
import { cn } from "cn";
import { Panel } from "@/client/components/optic";
import { OpticFinish } from "@/client/features/optic/OpticFinish";

/**
 * A card that stands in for a whole page: not found, a crash or an auth
 * failure. These render inside the app shell or on their own (the root error
 * and not-found routes), so the card turns the Optic finish on itself.
 */
export function StatusCard({
  title,
  children,
  actions,
  actionsAlign = "start",
  wide = false,
  centered = false,
}: {
  title?: ReactNode;
  children?: ReactNode;
  actions?: ReactNode;
  actionsAlign?: "start" | "end";
  /** 672px instead of 448px, for setup instructions. */
  wide?: boolean;
  /** Centered text and actions. */
  centered?: boolean;
}) {
  return (
    <>
      <OpticFinish />
      <Panel
        as="div"
        className={cn(
          "o-status",
          wide && "o-status-wide",
          centered && "o-status-center",
        )}
      >
        {title ? <h2 className="o-status-title">{title}</h2> : null}
        {children ? <div className="o-status-body">{children}</div> : null}
        {actions ? (
          <div
            className={cn(
              "o-status-actions",
              actionsAlign === "end" && "o-status-end",
            )}
          >
            {actions}
          </div>
        ) : null}
      </Panel>
    </>
  );
}
