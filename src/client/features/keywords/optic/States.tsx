import { WarningIcon, GlobeIcon } from "@phosphor-icons/react";
import { getErrorCode } from "@/client/lib/error-messages";
import { PaidSearchActions } from "@/client/features/billing/PaidSearchActions";
import { LOCATIONS } from "@/client/features/keywords/utils";
import type { KeywordResearchControllerState } from "@/client/features/keywords/page/types";
import { SerpColumn } from "./SerpColumn";
import { DataGrid, Difficulty, fmtInt } from "@/client/components/optic";

const GHOST_WIDTHS = [62, 48, 70, 40, 56, 66, 44, 58, 50, 64];

/** Replace the chart skeleton in place. Even a short phone viewport should
 * show useful matches while the slower source or local volumes arrive. */
export function LoadingPanels({
  controller,
}: {
  controller: KeywordResearchControllerState;
}) {
  const { previewRows, searchedKeyword, researchError, locationName } =
    controller;
  if (previewRows?.length) {
    return (
      <section className="o-panel o-overview o-thick o-cast">
        <div className="o-ov-main o-results">
          <header className="o-res-head">
            <h2 className="o-panel-title">First matches</h2>
            <span className="o-hint" role="status">
              {researchError
                ? "Partial results"
                : locationName
                  ? "Checking local volume…"
                  : "Finding more ideas…"}
            </span>
          </header>
          <DataGrid
            label="First keyword matches"
            rows={previewRows.slice(0, 7)}
            getRowId={(row) => row.keyword}
            columns={[
              {
                id: "keyword",
                header: "Keyword",
                width: "minmax(0, 1fr)",
                cell: (row) => (
                  <span
                    className="o-kw"
                    ref={
                      row === previewRows[0]
                        ? controller.firstResultRef
                        : undefined
                    }
                    data-result="matches"
                  >
                    <span className="o-preview-label" title={row.keyword}>
                      {row.keyword}
                    </span>
                  </span>
                ),
              },
              {
                id: "volume",
                header: "Volume",
                width: "96px",
                align: "end",
                cell: (row) => fmtInt(row.searchVolume),
              },
              {
                id: "difficulty",
                header: "Difficulty",
                width: "124px",
                align: "end",
                hideBelow: 480,
                cell: (row) => <Difficulty value={row.keywordDifficulty} />,
              },
            ]}
          />
        </div>
        {controller.activeSerpKeyword ? (
          <SerpColumn controller={controller} />
        ) : null}
      </section>
    );
  }

  return (
    <>
      <section className="o-panel o-overview o-thick o-cast" aria-hidden>
        <div className="o-ov-main">
          <div className="o-ov-top">
            <div className="o-ov-head">
              <span className="o-ghost" style={{ width: 220, height: 14 }} />
            </div>
            <div className="o-metrics">
              {[72, 56, 64, 52].map((width, index) => (
                <div key={index} className="o-metric">
                  <span className="o-ghost" style={{ width: 84, height: 6 }} />
                  <span
                    className="o-ghost"
                    style={{ width, height: 14, marginTop: 14 }}
                  />
                </div>
              ))}
            </div>
          </div>
          <div className="o-trend-wrap">
            <div className="o-sub-head">
              <span className="o-ghost" style={{ width: 140 }} />
            </div>
            <div
              className="o-chart"
              style={{
                display: "flex",
                alignItems: "flex-end",
                gap: "4%",
                padding: "0 2% 24px",
              }}
            >
              {[40, 40, 40, 40, 40, 40, 40, 40, 40, 40, 40, 40].map(
                (height, index) => (
                  <span
                    key={index}
                    className="o-ghost"
                    style={{
                      flex: 1,
                      height: `${height}%`,
                      borderRadius: "4px 4px 0 0",
                    }}
                  />
                ),
              )}
            </div>
          </div>
        </div>
        <div className="o-serp">
          <div className="o-sub-head">
            <span className="o-ghost" style={{ width: 96 }} />
          </div>
          <div className="o-serp-body">
            {GHOST_WIDTHS.slice(0, 8).map((width, index) => (
              <div
                key={index}
                className="o-serp-ghost"
                style={index === 0 ? { boxShadow: "none" } : undefined}
              >
                <span
                  className="o-ghost"
                  style={{ width: 12, marginLeft: "auto" }}
                />
                <span className="o-ghost" style={{ width: 16, height: 16 }} />
                <span className="o-ghost" style={{ width: `${width}%` }} />
              </div>
            ))}
          </div>
        </div>
      </section>
      <section className="o-panel o-results o-thick o-cast" aria-busy>
        <header className="o-res-head">
          <h2 className="o-panel-title">Keyword ideas</h2>
        </header>
        <p className="o-sr o-load-sr" role="status">
          Finding keyword ideas for “{searchedKeyword}”
        </p>
        <div className="o-tbl o-skeleton" aria-hidden>
          {GHOST_WIDTHS.map((width, index) => (
            <div key={index} className="o-row">
              <span className="o-cell o-cb">
                <span className="o-ghost" style={{ width: 16, height: 16 }} />
              </span>
              <span className="o-cell">
                <span className="o-ghost" style={{ width: `${width}%` }} />
              </span>
              <span className="o-cell">
                <span
                  className="o-ghost"
                  style={{ width: 52, marginLeft: "auto" }}
                />
              </span>
              <span className="o-cell">
                <span
                  className="o-ghost"
                  style={{ width: 64, marginLeft: "auto" }}
                />
              </span>
              <span className="o-cell o-c-cpc">
                <span
                  className="o-ghost"
                  style={{ width: 40, marginLeft: "auto" }}
                />
              </span>
              <span className="o-cell o-c-comp">
                <span
                  className="o-ghost"
                  style={{ width: 36, marginLeft: "auto" }}
                />
              </span>
              <span className="o-cell o-c-intent">
                <span className="o-ghost" style={{ width: 88 }} />
              </span>
              <span className="o-cell o-c-act" />
            </div>
          ))}
        </div>
      </section>
    </>
  );
}

/** A failed search. Results that already arrived stay on screen below it. */
export function ResearchError({
  controller,
  message,
  inline,
}: {
  controller: KeywordResearchControllerState;
  message: string;
  /** Results are still on screen: a strip, not a panel. */
  inline: boolean;
}) {
  const code = getErrorCode(controller.researchMutationError);
  const outOfCredits = code === "INSUFFICIENT_CREDITS";
  const action = (
    <PaidSearchActions
      outOfCredits={outOfCredits}
      onRetry={code === "UNKNOWN_LOCATION" ? undefined : controller.retrySearch}
      retrying={controller.researchRetrying}
    />
  );

  if (inline) {
    return (
      <div
        className="o-panel o-thick o-cast"
        role="alert"
        style={{ padding: "12px 0 0" }}
      >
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
        <h3>
          {outOfCredits
            ? "You're out of credits"
            : "This search didn't go through"}
        </h3>
        <p>{message}</p>
        <div className="o-actions">{action}</div>
      </div>
    </section>
  );
}

export function NoResults({
  controller,
}: {
  controller: KeywordResearchControllerState;
}) {
  const { lastSearchKeyword, lastSearchLocationCode } = controller;
  return (
    <section className="o-panel o-thick o-cast">
      <div className="o-msg">
        <span className="o-ic">
          <GlobeIcon aria-hidden />
        </span>
        <h3>Not enough keyword data for this search yet</h3>
        <p>
          We couldn't find keyword ideas for “{lastSearchKeyword}” in{" "}
          {LOCATIONS[lastSearchLocationCode] || "this location"}. Try a broader
          phrase, another country, or the Auto keyword source in Options.
        </p>
      </div>
    </section>
  );
}
