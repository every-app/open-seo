const ROW_WIDTHS = [64, 48, 72, 40, 58, 66, 44, 52];
const BAR_HEIGHTS = [34, 40, 30, 34, 36, 40, 70, 46, 38, 36, 52, 32];

/**
 * While a lookup runs: the overview and citations keep their shape, and one
 * line says what is being fetched and roughly how long it takes.
 */
export function BrandLookupLoadingState({ query }: { query: string }) {
  return (
    <>
      <section
        className="o-panel bl-overview o-thick o-cast"
        aria-busy
        aria-label="Overview"
      >
        <div className="bl-ov-main">
          <div className="o-ov-top">
            <div className="o-ov-head">
              <span className="o-ghost" style={{ width: 180, height: 14 }} />
            </div>
            <div className="o-metrics" aria-hidden>
              {[72, 92].map((width, index) => (
                <div key={index} className="o-metric">
                  <span className="o-ghost" style={{ width: 84, height: 6 }} />
                  <span
                    className="o-ghost"
                    style={{ width, height: 14, marginTop: 14 }}
                  />
                  <span
                    className="o-ghost"
                    style={{ width: 150, height: 6, marginTop: 14 }}
                  />
                </div>
              ))}
            </div>
          </div>
          <div className="o-trend-wrap" aria-hidden>
            <div className="o-sub-head">
              <span className="o-ghost" style={{ width: 150 }} />
            </div>
            <div className="bl-ghost-chart">
              {BAR_HEIGHTS.map((height, index) => (
                <span
                  key={index}
                  className="o-ghost"
                  style={{ height: `${height}%` }}
                />
              ))}
            </div>
          </div>
        </div>
        <div className="bl-ov-side" aria-hidden>
          <div className="o-sub-head">
            <span className="o-ghost" style={{ width: 96 }} />
          </div>
          {[86, 60, 34].map((width, index) => (
            <div key={index} className="bl-ghost-sov">
              <span className="o-ghost" style={{ width: `${width}%` }} />
              <span className="o-ghost" style={{ width: "100%", height: 4 }} />
            </div>
          ))}
        </div>
      </section>
      <section
        className="o-panel o-results o-thick o-cast"
        aria-busy
        aria-label="Citations"
      >
        <header className="o-res-head">
          <h2 className="o-panel-title">Prompts</h2>
        </header>
        <p className="o-sr o-load-sr" role="status">
          Looking up “{query}” in ChatGPT and Google AI Overview
        </p>
        <div className="o-tbl o-skeleton bl-ghost-grid" aria-hidden>
          {ROW_WIDTHS.map((width, index) => (
            <div key={index} className="o-row">
              <span className="o-cell">
                <span className="o-ghost" style={{ width: `${width}%` }} />
              </span>
              <span className="o-cell">
                <span
                  className="o-ghost"
                  style={{ width: 56, marginLeft: "auto" }}
                />
              </span>
            </div>
          ))}
        </div>
      </section>
    </>
  );
}
