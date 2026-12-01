import type { ReactNode } from "react";
import { WarningCircleIcon } from "@phosphor-icons/react";
import { Btn, SectionMessage } from "@/client/components/optic";
import { Note } from "@/client/features/settings/optic/layout";

/**
 * A failure message with an optional retry.
 *
 * - `inline`: red text and a small button, inside a card or a table.
 * - `card`: a red note, above or in place of a section.
 * - `page`: a centered block that replaces the whole page content.
 */
export function ErrorState({
  title,
  message,
  onRetry,
  isRetrying = false,
  action,
  variant = "card",
}: {
  title?: string;
  message: string;
  onRetry?: () => void;
  /** Shows the retry button as pending, for example while `isFetching`. */
  isRetrying?: boolean;
  /** Replaces the retry button, for errors a retry cannot fix. */
  action?: ReactNode;
  variant?: "inline" | "card" | "page";
}) {
  const button =
    action ??
    (onRetry ? (
      <Btn
        variant="secondary"
        size={variant === "page" ? undefined : "sm"}
        pending={isRetrying}
        onClick={onRetry}
      >
        Try again
      </Btn>
    ) : null);

  if (variant === "page") {
    return (
      <SectionMessage
        icon={WarningCircleIcon}
        tone="bad"
        title={title ?? "Something went wrong"}
        actions={button}
      >
        {message}
      </SectionMessage>
    );
  }

  if (variant === "inline") {
    return (
      <div
        role="alert"
        className="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm text-destructive"
      >
        <span>{message}</span>
        {button}
      </div>
    );
  }

  return (
    <Note tone="bad" action={button}>
      {title ? (
        <>
          <p className="font-medium">{title}</p>
          <p>{message}</p>
        </>
      ) : (
        message
      )}
    </Note>
  );
}
