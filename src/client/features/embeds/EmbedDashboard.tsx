import { ArrowClockwiseIcon } from "@phosphor-icons/react";
import { PageFrame, PageHead } from "@/client/components/optic";
import { EMBED_LABELS, EmbedWidget, type EmbedPage } from "@/shared/embeds";
import { SearchConsoleReport } from "./SearchConsoleReport";
import { RankReport } from "./RankReport";
import { SavedReport } from "./SavedReport";
import { PromptReport } from "./PromptReport";

const reports = {
  [EmbedWidget.Rankings]: RankReport,
  [EmbedWidget.SearchConsole]: SearchConsoleReport,
  [EmbedWidget.SavedKeywords]: SavedReport,
  [EmbedWidget.PromptTracking]: PromptReport,
};

export function EmbedDashboard({ page }: { page: EmbedPage }) {
  const single = page.widgets.length === 1 ? page.widgets[0] : undefined;
  return (
    <main className="o-embed">
      <PageFrame
        head={
          <PageHead
            parent={
              single && page.domain ? (
                <span className="truncate">{page.domain}</span>
              ) : undefined
            }
            title={single ? EMBED_LABELS[single] : (page.domain ?? "OpenSEO")}
            actions={
              <button
                type="button"
                className="o-btn o-btn-quiet o-sm"
                onClick={() => window.location.reload()}
              >
                <ArrowClockwiseIcon aria-hidden /> Refresh
              </button>
            }
          />
        }
      >
        {page.widgets.map((widget) => {
          const Report = reports[widget];
          return (
            <section
              key={widget}
              aria-label={EMBED_LABELS[widget]}
              className="o-content"
            >
              {!single && (
                <h2 className="o-panel-title">{EMBED_LABELS[widget]}</h2>
              )}
              <Report token={page.token} />
            </section>
          );
        })}
      </PageFrame>
    </main>
  );
}
