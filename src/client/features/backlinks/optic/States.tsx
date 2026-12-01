import { WarningIcon, ArrowClockwiseIcon } from "@phosphor-icons/react";
import { getErrorCode } from "@/client/lib/error-messages";
import { GetCreditsButton } from "@/client/features/billing/InsufficientCreditsError";
import { cssVars, Spinner } from "@/client/components/optic";
import type { BacklinksTab } from "@/types/schemas/backlinks";

const GHOST_WIDTHS = [62, 48, 70, 40, 56, 66, 44, 58, 50, 64];

// Ghost columns per view: the first is text, the rest numbers.
const GHOST_COLUMNS: Record<BacklinksTab, string> = {
  backlinks: "minmax(0, 2.4fr) minmax(0, 1.2fr) repeat(3, minmax(0, 1fr))",
  domains: "minmax(0, 2fr) repeat(4, minmax(0, 1fr))",
  pages: "minmax(0, 3fr) repeat(4, minmax(0, 1fr))",
};

/** A view's first load: ghost rows, and what is loading for screen readers. */
export function GhostRows({
  tab,
  label,
}: {
  tab: BacklinksTab;
  label: string;
}) {
  return (
    <>
      <p className="o-sr o-load-sr" role="status">
        {label}
      </p>
      <div
        className="o-tbl o-skeleton"
        aria-hidden
        style={cssVars({ "--cols": GHOST_COLUMNS[tab] })}
      >
        {GHOST_WIDTHS.map((width, index) => (
          <div key={index} className="o-row">
            <span className="o-cell">
              <span className="o-ghost" style={{ width: `${width}%` }} />
            </span>
            {[0, 1, 2, 3].map((column) => (
              <span key={column} className="o-cell">
                <span
                  className="o-ghost"
                  style={{
                    width: column === 0 && tab === "backlinks" ? "70%" : 44,
                    marginLeft:
                      column === 0 && tab === "backlinks" ? undefined : "auto",
                  }}
                />
              </span>
            ))}
          </div>
        ))}
      </div>
    </>
  );
}

/** A lookup on its way: both panels keep their shape. */
export function LoadingPanels({ target }: { target: string }) {
  return (
    <>
      <section
        className="o-panel o-overview bl-overview o-thick o-cast"
        aria-hidden
      >
        <div className="o-ov-main">
          <div className="o-ov-top">
            <div className="o-ov-head">
              <span className="o-ghost" style={{ width: 200, height: 14 }} />
            </div>
            <div className="o-metrics">
              {[64, 72, 48, 48].map((width, index) => (
                <div key={index} className="o-metric">
                  <span className="o-ghost" style={{ width: 96, height: 6 }} />
                  <span
                    className="o-ghost"
                    style={{ width, height: 14, marginTop: 14 }}
                  />
                </div>
              ))}
            </div>
            <div className="bl-facts">
              {[132, 108, 112, 136].map((width, index) => (
                <span
                  key={index}
                  className="o-ghost"
                  style={{ width, height: 6 }}
                />
              ))}
            </div>
          </div>
          <div className="o-trend-wrap">
            <div className="o-sub-head">
              <span className="o-ghost" style={{ width: 120 }} />
            </div>
            <div className="o-chart bl-ghost-chart">
              {Array.from({ length: 12 }, (_, index) => (
                <span
                  key={index}
                  className="o-ghost"
                  style={{ height: `${18 + index * 5}%` }}
                />
              ))}
            </div>
          </div>
        </div>
        <div className="o-serp bl-changes">
          <div className="o-sub-head">
            <span className="o-ghost" style={{ width: 96 }} />
          </div>
          <div className="o-chart bl-ghost-chart">
            {Array.from({ length: 12 }, (_, index) => (
              <span
                key={index}
                className="o-ghost"
                style={{ height: `${index % 3 === 0 ? 40 : 24}%` }}
              />
            ))}
          </div>
        </div>
      </section>
      <section className="o-panel o-results o-thick o-cast" aria-busy>
        <header className="o-res-head">
          <span className="o-ghost" style={{ width: 280, height: 14 }} />
        </header>
        <GhostRows tab="backlinks" label={`Looking up ${target}`} />
      </section>
    </>
  );
}

/** The lookup itself failed: nothing to show yet, so the message takes the page. */
export function LookupError({
  error,
  message,
  onRetry,
  retrying,
}: {
  error: unknown;
  message: string;
  onRetry: () => void;
  retrying: boolean;
}) {
  const outOfCredits = getErrorCode(error) === "INSUFFICIENT_CREDITS";
  return (
    <section className="o-panel o-thick o-cast" role="alert">
      <div className="o-msg">
        <span className={outOfCredits ? "o-ic o-warn" : "o-ic o-bad"}>
          <WarningIcon aria-hidden />
        </span>
        <h3>
          {outOfCredits
            ? "You're out of credits"
            : "This lookup didn't go through"}
        </h3>
        <p>{message}</p>
        <div className="o-actions">
          {outOfCredits ? (
            <GetCreditsButton />
          ) : (
            <button
              type="button"
              className="o-btn o-btn-secondary o-sm"
              disabled={retrying}
              onClick={onRetry}
            >
              {retrying ? (
                <Spinner size="xs" />
              ) : (
                <ArrowClockwiseIcon aria-hidden />
              )}
              Try again
            </button>
          )}
        </div>
      </div>
    </section>
  );
}
