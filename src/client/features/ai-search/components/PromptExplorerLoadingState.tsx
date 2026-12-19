import { formatModelLabel } from "@/shared/prompt-explorer-labels";
import type { PromptExplorerModel } from "@/types/schemas/ai-search";
import { Comparison } from "./PromptExplorerResults";
import { ModelIcon } from "./marks";

const LINE_WIDTHS = ["92%", "100%", "84%", "96%", "71%", "88%", "64%"];
const SOURCE_WIDTHS = [70, 54, 78, 62, 48, 66];

/**
 * While the models answer, the comparison and the reader keep their shape and
 * the models on their way are named.
 */
export function PromptExplorerLoadingState({
  models,
  brand,
}: {
  models: PromptExplorerModel[];
  brand: string;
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
        <Comparison
          brand={brand}
          finished={0}
          rows={models.map((model) => ({ model, status: "pending" }))}
        />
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
