import type { ReactNode } from "react";
import type { ResearchScope } from "@/shared/researchScope";
import { WarningIcon } from "@phosphor-icons/react";
import { getErrorCode } from "@/client/lib/error-messages";
import { PaidSearchActions } from "@/client/features/billing/PaidSearchActions";
import { PreviewSlot, ChartSkeleton } from "@/client/components/optic";

export function LoadingOverview({
  target,
  scope,
  pageHistory,
  preview,
}: {
  target: string;
  scope: ResearchScope;
  pageHistory: boolean;
  preview: ReactNode;
}) {
  const charts =
    scope === "domain" ||
    scope === "subdomains" ||
    (scope === "exact_url" && pageHistory);
  return (
    <>
      {!preview ? (
        <p className="o-sr" role="status">
          Looking up {target}
        </p>
      ) : null}
      <section
        className="o-panel o-overview bl-overview o-thick o-cast"
        data-single={charts ? undefined : ""}
      >
        <PreviewSlot preview={preview}>
          <div className="o-ov-top">
            <div className="o-ov-head">
              <span className="o-ghost" style={{ width: 200, height: 14 }} />
            </div>
            <div className="o-metrics">
              {[64, 72, 48, 48].map((width, index) => (
                <div
                  key={index}
                  className="o-metric"
                  style={{ paddingBlock: "5px 8px" }}
                >
                  <span className="o-ghost" style={{ width: 96, height: 6 }} />
                  <span
                    className="o-ghost"
                    style={{ width, height: 16, marginTop: 17 }}
                  />
                </div>
              ))}
            </div>
            <div className="bl-facts">
              {[132, 108, 112, 136].map((width, index) => (
                <span
                  key={index}
                  className="o-ghost"
                  style={{ width, height: 6, marginBlock: 7 }}
                />
              ))}
            </div>
            {!charts && (
              <div className="bl-scope-note">
                <span className="bl-note-lines">
                  <span className="o-ghost" style={{ width: "88%" }} />
                  <span className="o-ghost" style={{ width: "60%" }} />
                </span>
                <span className="o-ghost bl-note-action" />
              </div>
            )}
          </div>
          {charts ? (
            <div className="o-trend-wrap">
              <div className="o-sub-head">
                <span className="o-ghost" style={{ width: 134, height: 20 }} />
                <span className="o-ghost" style={{ width: 232, height: 28 }} />
              </div>
              <ChartSkeleton />
            </div>
          ) : null}
        </PreviewSlot>
        {charts ? (
          <div className="o-serp bl-changes" aria-hidden>
            <div className="o-sub-head">
              <span className="o-ghost" style={{ width: 96 }} />
            </div>
            <span
              className="o-ghost"
              style={{ width: 148, marginBlock: "10px 7px" }}
            />
            <ChartSkeleton />
          </div>
        ) : null}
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
          <PaidSearchActions
            outOfCredits={outOfCredits}
            onRetry={onRetry}
            retrying={retrying}
          />
        </div>
      </div>
    </section>
  );
}
