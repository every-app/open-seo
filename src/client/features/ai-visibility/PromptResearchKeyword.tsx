import { ResearchProgress } from "@/client/features/projects/WebsiteResearchProgress";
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
  Spinner,
} from "@/client/components/optic";
import { exportRows } from "@/client/lib/exportRows";
import { paidSearchOptions } from "@/client/lib/paidSearchOptions";
import { researchAiVisibilityPrompts } from "@/serverFunctions/ai-visibility";
import { normalizeAiSuggestion } from "@/shared/ai-prompt-suggestions";
import {
  PromptResearchStage,
  trackedPromptTexts,
  type AiPromptResearchResult,
  type AiResearchedPrompt,
  type AiTrackerState,
} from "@/shared/ai-visibility";
import { useWidth } from "./marks";
import { ResearchRow, Th } from "./ResearchRow";
import { TopicField } from "./TopicField";
import { TrackerPatchReview } from "./TrackerPatchReview";
import { AiLoadFailed, AiLoading, aiVisibilityKey } from "./shared";

/** Which optional columns fit; narrow panels keep the prompt and your brand. */
export type ResearchColumns = { site: boolean; sources: boolean };

const researchSteps = {
  [PromptResearchStage.Researching]: "Researching prompts for your topic",
  [PromptResearchStage.Collecting]: "Collecting AI answers",
  [PromptResearchStage.Reviewing]: "Reviewing citations",
};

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
 * Generated questions for a topic, most relevant first, with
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
  // Tracker edits must not start a new paid query or retry a failed one.
  const research = useQuery({
    queryKey: [...aiVisibilityKey(projectId), "research", keyword],
    queryFn: ({ client, queryKey }) => {
      const previous = client.getQueryData<AiPromptResearchResult>(queryKey);
      return researchAiVisibilityPrompts({
        data: {
          projectId,
          keyword,
          poll:
            previous?.running &&
            client.getQueryState(queryKey)?.status !== "error",
        },
      });
    },
    refetchInterval: (query) =>
      query.state.status === "success" && query.state.data?.running
        ? Math.max(1, Math.min(5000, query.state.data.remainingMs ?? 5000))
        : false,
    ...paidSearchOptions(true),
    staleTime: (query) =>
      query.state.data?.partial ? 15 * 60 * 1000 : 60 * 60 * 1000,
  });
  const tracked = trackedPromptTexts(state.prompts);
  const prompts = (research.data?.prompts ?? []).map((prompt) => ({
    ...prompt,
    tracked: tracked.has(normalizeAiSuggestion(prompt.text)),
  }));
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
  if (research.isPending) body = <AiLoading label="Loading prompts" />;
  else if (
    research.isSuccess &&
    research.data.stage === PromptResearchStage.Queued
  )
    body = (
      <ResearchProgress
        current={0}
        steps={["Waiting to start"]}
        note="Research takes up to a minute once it starts."
      />
    );
  else if (research.data?.running && !prompts.length && !research.isError)
    body = (
      <ResearchProgress
        current={Object.keys(researchSteps).indexOf(
          research.data?.stage ?? PromptResearchStage.Researching,
        )}
        note="This can take up to a minute."
        steps={Object.values(researchSteps)}
      />
    );
  else if (research.isError && !prompts.length)
    body = (
      <div className="av-divider">
        <AiLoadFailed
          title="This research didn't go through"
          retryAfterTopUp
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
        <p>Try describing the topic another way.</p>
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
              checked={chosen.includes(prompt.text)}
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
              {prompts.length > 0 ? (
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
          {research.isError && prompts.length > 0 && (
            <AiLoadFailed
              title="Couldn’t refresh the remaining answers"
              retryAfterTopUp
              error={research.error}
              retry={() => void research.refetch()}
              retrying={research.isFetching}
            />
          )}
          {!research.isError &&
            research.data?.running &&
            prompts.length > 0 && (
              <p
                role="status"
                className="flex items-center gap-2 px-5 py-3 text-sm text-muted-foreground"
              >
                <Spinner />
                Collecting more prompts
              </p>
            )}
          {research.data?.partial && (
            <p className="px-5 py-3 text-sm text-muted-foreground">
              Some prompts returned no cited answer. Showing the results
              available.
            </p>
          )}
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
