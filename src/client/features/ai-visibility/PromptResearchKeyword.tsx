import { useRef, useState, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ChatCenteredTextIcon, PlusIcon } from "@phosphor-icons/react";
import {
  Checkbox,
  cssVars,
  ExportMenu,
  PageFrame,
  Panel,
  SelectionDock,
} from "@/client/components/optic";
import { exportRows } from "@/client/lib/exportRows";
import { researchAiVisibilityPrompts } from "@/serverFunctions/ai-visibility";
import { normalizeAiSuggestion } from "@/shared/ai-prompt-suggestions";
import type {
  AiResearchedPrompt,
  AiTrackerState,
} from "@/shared/ai-visibility";
import { useWidth } from "./marks";
import { ResearchRow, Th } from "./ResearchRow";
import { TopicField } from "./TopicField";
import { TrackerPatchReview } from "./TrackerPatchReview";
import { AiLoadFailed, aiVisibilityKey } from "./shared";

/** Which optional columns fit; narrow panels keep the prompt and your brand. */
export type ResearchColumns = { site: boolean; sources: boolean };

function tracksFor(columns: ResearchColumns) {
  return [
    "36px",
    columns.sources ? "minmax(260px, 1fr)" : "minmax(0, 1fr)",
    columns.sources ? "120px" : "40px",
    columns.site ? "112px" : null,
    columns.sources ? "minmax(132px, 168px)" : null,
    "44px",
  ]
    .filter(Boolean)
    .join(" ");
}

/**
 * The questions people ask AI about one keyword, most asked first, with
 * whether ChatGPT's answer named or cited you. Select prompts to track them.
 */
export function PromptResearchKeyword({
  projectId,
  state,
  keyword,
  head,
  band,
}: {
  projectId: string;
  state: AiTrackerState;
  keyword: string;
  head: ReactNode;
  band: ReactNode;
}) {
  const queryClient = useQueryClient();
  const boxRef = useRef<HTMLDivElement>(null);
  const width = useWidth(boxRef);
  const columns: ResearchColumns = {
    site: width >= 640,
    sources: width >= 560,
  };
  const tracks = tracksFor(columns);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [expanded, setExpanded] = useState<string | null>(null);
  // The prompts to track and their topic, while the user reviews them.
  const [change, setChange] = useState<{
    prompts: string[];
    topic: string;
  } | null>(null);
  // The tracked prompts refresh tracked flags after any tracker edit. The
  // server reuses its cached provider response, so this costs no extra credits.
  const research = useQuery({
    queryKey: [
      ...aiVisibilityKey(projectId),
      "research",
      keyword,
      state.prompts.filter((prompt) => !prompt.archived).map(({ id }) => id),
    ],
    queryFn: () =>
      researchAiVisibilityPrompts({ data: { projectId, keyword } }),
    retry: false,
    staleTime: 60 * 60 * 1000,
    refetchOnWindowFocus: false,
  });
  const prompts = research.data?.prompts ?? [];
  const selectable = prompts.filter((prompt) => !prompt.tracked);
  // Table order, so the review lists prompts as the user sees them.
  const chosen = selectable
    .filter((prompt) => selected.has(prompt.text))
    .map((prompt) => prompt.text);
  // Defaults to the saved topic that matches the keyword, else the keyword.
  const track = () =>
    setChange({
      prompts: chosen,
      topic:
        state.topics.find(
          (name) =>
            normalizeAiSuggestion(name) === normalizeAiSuggestion(keyword),
        ) ?? keyword,
    });
  const topic = change?.topic.trim();
  const toggle = (text: string, on: boolean) => {
    const next = new Set(selected);
    if (on) next.add(text);
    else next.delete(text);
    setSelected(next);
  };
  const all = selectable.length > 0 && chosen.length === selectable.length;
  const named = prompts.filter((prompt) => prompt.brandMentioned).length;
  const cited = prompts.filter((prompt) => prompt.ownDomainCited).length;
  const trackedCount = prompts.length - selectable.length;

  let body: ReactNode;
  if (research.isPending)
    body = (
      <>
        <p className="o-sr o-load-sr" role="status">
          Finding the questions people ask about “{keyword}”
        </p>
        <div
          className="o-tbl o-skeleton av-rtbl"
          aria-hidden
          style={cssVars({ "--cols": tracks })}
        >
          {[64, 52, 70, 46, 58, 66, 40, 60].map((ghost, index) => (
            <div key={index} className="o-row">
              <span className="o-cell o-cb">
                <span className="o-ghost" style={{ width: 16, height: 16 }} />
              </span>
              <span className="o-cell">
                <span className="o-ghost" style={{ width: `${ghost}%` }} />
              </span>
            </div>
          ))}
        </div>
      </>
    );
  else if (research.isError)
    body = (
      <div className="av-divider">
        <AiLoadFailed
          title="This research didn't go through"
          error={research.error}
          retry={() => void research.refetch()}
          retrying={research.isFetching}
        />
      </div>
    );
  else if (!prompts.length)
    body = (
      <div className="o-msg o-msg-divider">
        <span className="o-ic">
          <ChatCenteredTextIcon aria-hidden />
        </span>
        <h3>No prompts found for “{keyword}”</h3>
        <p>Try a shorter, broader term.</p>
      </div>
    );
  else
    body = (
      <div
        className="o-tbl av-rtbl"
        role="table"
        aria-label={`Prompts about ${keyword}`}
        style={cssVars({ "--cols": tracks })}
      >
        <div className="o-thead" role="row">
          <span className="o-cell o-cb" role="columnheader">
            <Checkbox
              label={
                all ? "Clear selection" : "Select all prompts you don't track"
              }
              checked={all}
              indeterminate={chosen.length > 0 && !all}
              onChange={() =>
                setSelected(
                  all ? new Set() : new Set(selectable.map((p) => p.text)),
                )
              }
            />
          </span>
          <Th>Prompt</Th>
          <Th help="Whether ChatGPT's answer names your brand">
            {columns.sources ? "Brand" : <span className="o-sr">Brand</span>}
          </Th>
          {columns.site ? (
            <Th help="Whether ChatGPT's answer cites a page on your site">
              Site
            </Th>
          ) : null}
          {columns.sources ? <Th>Sources</Th> : null}
          <span role="columnheader">
            <span className="o-sr">Details</span>
          </span>
        </div>
        <div className="o-tbody" role="rowgroup">
          {prompts.map((prompt) => (
            <ResearchRow
              columns={columns}
              key={prompt.text}
              prompt={prompt}
              checked={selected.has(prompt.text)}
              onCheck={(on) => toggle(prompt.text, on)}
              expanded={expanded === prompt.text}
              onToggle={() =>
                setExpanded(expanded === prompt.text ? null : prompt.text)
              }
            />
          ))}
        </div>
      </div>
    );

  return (
    <>
      <PageFrame
        head={head}
        band={band}
        dock={
          prompts.length ? (
            <SelectionDock
              count={chosen.length}
              total={selectable.length}
              onSelectAll={() =>
                setSelected(new Set(selectable.map((p) => p.text)))
              }
              onClear={() => setSelected(new Set())}
            >
              <button
                type="button"
                className="o-btn o-btn-quiet"
                onClick={track}
              >
                <PlusIcon aria-hidden />
                <span className="o-t">Track prompts</span>
              </button>
            </SelectionDock>
          ) : null
        }
      >
        <Panel className="o-results" labelledBy="av-research-title">
          <header className="o-res-head">
            <h2 className="o-panel-title" id="av-research-title">
              Questions about “{keyword}”
              {research.data ? (
                <span className="o-count">{prompts.length}</span>
              ) : null}
            </h2>
            {research.data && prompts.length ? (
              <span className="av-research-sum">
                <span>
                  <b>{named}</b> named
                </span>
                <span>
                  <b>{cited}</b> cited
                </span>
                {trackedCount ? (
                  <span>
                    <b>{trackedCount}</b> tracked
                  </span>
                ) : null}
              </span>
            ) : null}
            {prompts.length ? (
              <>
                <span className="o-grow" />
                <ExportMenu
                  // Each prompt's source URLs share one cell, which the Sheets
                  // paste would turn into one broken link.
                  formats={["csv", "excel"]}
                  label={`Export ${prompts.length} ${prompts.length === 1 ? "prompt" : "prompts"}`}
                  onExport={(format) =>
                    void exportRows({
                      format,
                      feature: "ai_prompt_research",
                      ...promptsToTable(prompts),
                      filename: `prompt-research-${keyword.trim().replaceAll(/\s+/g, "-")}`,
                    })
                  }
                />
              </>
            ) : null}
          </header>
          <div ref={boxRef}>{body}</div>
        </Panel>
      </PageFrame>
      {change && (
        <TrackerPatchReview
          projectId={projectId}
          state={state}
          patch={{
            prompts: change.prompts.map((text) => ({
              text,
              topic: topic || undefined,
            })),
          }}
          canSave={Boolean(topic)}
          onClose={() => setChange(null)}
          onSaved={(next) => {
            queryClient.setQueryData(
              [...aiVisibilityKey(projectId), "tracker"],
              next,
            );
            setChange(null);
            setSelected(new Set());
          }}
        >
          <TopicField
            topics={state.topics}
            value={change.topic}
            onChange={(name) => setChange({ ...change, topic: name })}
          />
        </TrackerPatchReview>
      )}
    </>
  );
}

function promptsToTable(prompts: AiResearchedPrompt[]) {
  return {
    headers: ["Prompt", "Brand named", "Site cited", "Tracked", "Sources"],
    rows: prompts.map((prompt) => [
      prompt.text,
      prompt.brandMentioned ? "Yes" : "No",
      prompt.ownDomainCited ? "Yes" : "No",
      prompt.tracked ? "Yes" : "No",
      prompt.sources.map((source) => source.url).join("\n"),
    ]),
  };
}
