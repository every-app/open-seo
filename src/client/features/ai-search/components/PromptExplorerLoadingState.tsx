import { formatModelLabel } from "@/shared/prompt-explorer-labels";
import type { PromptExplorerModel } from "@/types/schemas/ai-search";
import { ModelIcon } from "./marks";

const LINE_WIDTHS = ["92%", "100%", "84%", "96%", "71%", "88%", "64%"];
const SOURCE_WIDTHS = [70, 54, 78, 62, 48, 66];

/**
 * While the models answer, the comparison and the reader keep their shape and
 * the models on their way are named.
 */
export function PromptExplorerLoadingState({
  models,
}: {
  models: PromptExplorerModel[];
}) {
  return (
    <>
      <p className="o-sr" role="status">
        Asking{" "}
        {models.length === 1
          ? formatModelLabel(models[0])
          : `${models.length} models`}
      </p>
      {models.length > 1 ? (
        <section
          className="o-panel pe-compare o-thick o-cast"
          aria-busy
          aria-label="Answers"
        >
          <header className="o-res-head">
            <h2 className="o-panel-title">
              Answers<span className="o-count">{models.length}</span>
            </h2>
          </header>
          <div className="o-tbl o-skeleton pe-ghost-grid" aria-hidden>
            {models.map((model) => (
              <div key={model} className="o-row">
                <span className="o-cell">
                  <span className="pe-model">
                    <ModelIcon k={model} />
                    <b>{formatModelLabel(model)}</b>
                  </span>
                </span>
                <span className="o-cell">
                  <span className="o-ghost" style={{ width: 44 }} />
                </span>
                <span className="o-cell">
                  <span className="o-ghost" style={{ width: 64 }} />
                </span>
                <span className="o-cell">
                  <span
                    className="o-ghost"
                    style={{ width: 20, marginLeft: "auto" }}
                  />
                </span>
              </div>
            ))}
          </div>
        </section>
      ) : null}
      <section
        className="o-panel pe-reader o-thick o-cast"
        aria-busy
        aria-label="Answer"
      >
        <div className="pe-reader-main">
          {models.length > 1 ? (
            <header className="pe-reader-head" aria-hidden>
              <span className="o-ghost" style={{ width: 160, height: 14 }} />
            </header>
          ) : (
            <header className="pe-reader-head">
              <ModelIcon k={models[0] ?? "chat_gpt"} />
              <h2>{formatModelLabel(models[0] ?? "chat_gpt")}</h2>
            </header>
          )}
          <div className="pe-ghost-lines" aria-hidden>
            {LINE_WIDTHS.map((width, index) => (
              <span key={index} className="o-ghost" style={{ width }} />
            ))}
          </div>
        </div>
        <div className="pe-reader-side" aria-hidden>
          <div className="o-sub-head">
            <span className="o-ghost" style={{ width: 72 }} />
          </div>
          {SOURCE_WIDTHS.map((width, index) => (
            <div key={index} className="o-serp-ghost">
              <span
                className="o-ghost"
                style={{ width: 12, marginLeft: "auto" }}
              />
              <span className="o-ghost" style={{ width: 16, height: 16 }} />
              <span className="o-ghost" style={{ width: `${width}%` }} />
            </div>
          ))}
        </div>
      </section>
    </>
  );
}
