import { WarningIcon, ArrowClockwiseIcon } from "@phosphor-icons/react";
import { Spinner } from "@/client/components/optic";
import { GetCreditsButton } from "@/client/features/billing/InsufficientCreditsError";
import { getErrorCode } from "@/client/lib/error-messages";

/**
 * A failed search. Results that already arrived stay on screen below it as a
 * strip; with nothing to show, it takes the results' place as a panel.
 */
export function SearchError({
  error,
  title,
  message,
  onRetry,
  retrying,
  inline,
}: {
  error: unknown;
  /** The panel's title when it isn't a credits problem. */
  title: string;
  message: string;
  onRetry: () => void;
  retrying: boolean;
  /** Results are still on screen: a strip, not a panel. */
  inline: boolean;
}) {
  const outOfCredits = getErrorCode(error) === "INSUFFICIENT_CREDITS";
  const action = outOfCredits ? (
    <GetCreditsButton />
  ) : (
    <button
      type="button"
      className="o-btn o-btn-secondary o-sm"
      onClick={onRetry}
      disabled={retrying}
    >
      {retrying ? <Spinner size="xs" /> : <ArrowClockwiseIcon aria-hidden />}
      Try again
    </button>
  );

  if (inline) {
    return (
      <div className="o-panel pe-strip o-thick o-cast" role="alert">
        <div className="o-error-strip">
          <WarningIcon aria-hidden />
          <span>{message}</span>
          {action}
        </div>
      </div>
    );
  }
  return (
    <section className="o-panel o-thick o-cast" role="alert">
      <div className="o-msg">
        <span className={outOfCredits ? "o-ic o-warn" : "o-ic o-bad"}>
          <WarningIcon aria-hidden />
        </span>
        <h3>{outOfCredits ? "You're out of credits" : title}</h3>
        <p>{message}</p>
        <div className="o-actions">{action}</div>
      </div>
    </section>
  );
}
