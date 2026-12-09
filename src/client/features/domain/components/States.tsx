import type { CSSProperties, ReactNode } from "react";
import { WarningIcon, ArrowClockwiseIcon } from "@phosphor-icons/react";
import { cssVars, Spinner } from "@/client/components/optic";
import { GetCreditsButton } from "@/client/features/billing/InsufficientCreditsError";
import {
  getErrorCode,
  getStandardErrorMessage,
} from "@/client/lib/error-messages";

const GHOST_WIDTHS = [62, 48, 70, 40, 56, 66, 44, 58, 50, 64];

function Ghost({ style }: { style: CSSProperties }) {
  return <span className="o-ghost" style={style} />;
}

/**
 * While a lookup starts: the summary and the table keep their shape, and one
 * line says what is being fetched.
 */
export function LoadingPanels({
  target,
  tabs,
}: {
  target: string;
  tabs: ReactNode;
}) {
  return (
    <>
      <section className="o-panel o-thick o-cast o-dom-summary" aria-hidden>
        <div className="o-ov-head">
          <Ghost style={{ width: 16, height: 16 }} />
          <Ghost style={{ width: 180, height: 14 }} />
        </div>
        <div className="o-metrics">
          {[96, 64].map((width) => (
            <div key={width} className="o-metric">
              <Ghost style={{ width: 92, height: 6, marginTop: 5 }} />
              <Ghost style={{ width, height: 16, marginTop: 17 }} />
            </div>
          ))}
        </div>
      </section>
      <section
        className="o-panel o-results o-thick o-cast"
        aria-busy
        aria-label="Top keywords"
      >
        <header className="o-res-head">{tabs}</header>
        <TableLoading message={`Looking up “${target}”`} variant="keywords" />
      </section>
    </>
  );
}

/** Ghost rows shaped like the table that's coming, and what is loading for
 * screen readers. */
export function TableLoading({
  message,
  variant,
}: {
  message: string;
  variant: "keywords" | "pages";
}) {
  return (
    <>
      <p className="o-sr o-load-sr" role="status">
        {message}
      </p>
      <div
        className={`o-tbl o-skeleton o-dom-ghost-${variant}`}
        aria-hidden
        style={cssVars({ "--cols": GHOST_COLS[variant] })}
      >
        {GHOST_WIDTHS.map((width, index) => (
          <div key={index} className="o-row">
            {variant === "keywords" ? (
              <span className="o-cell o-cb">
                <Ghost style={{ width: 16, height: 16 }} />
              </span>
            ) : null}
            <span className="o-cell">
              <Ghost style={{ width: `${width}%` }} />
            </span>
            {GHOST_NUMBERS[variant].map((numberWidth, cell) => (
              <span key={cell} className="o-cell">
                <Ghost style={{ width: numberWidth, marginLeft: "auto" }} />
              </span>
            ))}
            {variant === "keywords" ? (
              <span className="o-cell">
                <Ghost style={{ width: `${width + 10}%` }} />
              </span>
            ) : null}
          </div>
        ))}
      </div>
    </>
  );
}

// Same tracks as the real tables, so nothing moves when rows arrive.
const GHOST_COLS = {
  keywords:
    "36px minmax(180px, 1.5fr) 72px 92px 96px 112px 84px minmax(140px, 1fr) 80px",
  pages: "minmax(140px, 640px) 88px 80px 96px minmax(48px, 1fr)",
};
const GHOST_NUMBERS = {
  keywords: [20, 40, 52, 64, 40],
  pages: [40, 32, 32],
};

/**
 * A failed lookup or table. Out of credits, a retry can't help, so it offers
 * credits instead. `inline` keeps loaded rows on screen under a strip.
 */
export function FailedMessage({
  error,
  title,
  fallback,
  onRetry,
  retrying,
  inline = false,
  divider = true,
}: {
  error: unknown;
  title: string;
  fallback: string;
  onRetry: () => void;
  retrying: boolean;
  inline?: boolean;
  /** A hairline above, when the message follows a panel head. */
  divider?: boolean;
}) {
  const outOfCredits = getErrorCode(error) === "INSUFFICIENT_CREDITS";
  const message = getStandardErrorMessage(error, fallback);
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
      <div className="o-error-strip" role="alert">
        <WarningIcon aria-hidden />
        <span>{message}</span>
        {action}
      </div>
    );
  }
  return (
    <div className={divider ? "o-msg o-msg-divider" : "o-msg"} role="alert">
      <span className={outOfCredits ? "o-ic o-warn" : "o-ic o-bad"}>
        <WarningIcon aria-hidden />
      </span>
      <h3>{outOfCredits ? "You're out of credits" : title}</h3>
      <p>{message}</p>
      <div className="o-actions">{action}</div>
    </div>
  );
}
