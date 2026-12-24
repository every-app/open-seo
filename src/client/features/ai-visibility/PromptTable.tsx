import { useMemo, useRef, useState } from "react";
import {
  ArrowDownIcon,
  MagnifyingGlassIcon,
  XIcon,
} from "@phosphor-icons/react";
import { groupByProp, sort as sortList } from "remeda";
import {
  AI_ENGINE_LABELS,
  type AiEngine,
  type AiObservationRow,
  type AiPrompt,
} from "@/shared/ai-visibility";
import { ConfirmAction, cssVars, Seg } from "@/client/components/optic";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/client/components/ui/tooltip";
import type { AiTrackerPatch } from "@/types/schemas/ai-visibility";
import { EngineMark, useWidth } from "./marks";
import {
  namedCompetitors,
  PromptRow,
  rates,
  TopicRow,
  type PromptColumns,
  type RowActions,
} from "./PromptRows";
import { RenameTopicDialog } from "./RenameTopicDialog";

export enum BrandedFilter {
  All = "all",
  NonBranded = "neutral",
  Branded = "branded",
  Excluded = "excluded",
}

type SortField = "mentioned" | "cited" | "competitors";

export function promptMatches(
  prompt: AiPrompt,
  search: string,
  branded: BrandedFilter,
) {
  return (
    (branded === BrandedFilter.Excluded
      ? prompt.excludeFromMetrics
      : branded === BrandedFilter.All ||
        prompt.branded === (branded === BrandedFilter.Branded)) &&
    (!search ||
      prompt.text.toLocaleLowerCase().includes(search.toLocaleLowerCase()))
  );
}
type Sort = { field: SortField; dir: "asc" | "desc" } | null;

/** The search box and branded filter above the prompt table. */
export function PromptFilters({
  search,
  onSearch,
  branded,
  onBranded,
}: {
  search: string;
  onSearch: (value: string) => void;
  branded: BrandedFilter;
  onBranded: (value: BrandedFilter) => void;
}) {
  return (
    <>
      <label className="o-field av-search">
        <MagnifyingGlassIcon aria-hidden />
        <input
          aria-label="Search tracked prompts"
          placeholder="Search prompts"
          value={search}
          onChange={(event) => onSearch(event.target.value)}
        />
        {search ? (
          <button
            type="button"
            className="av-field-clear"
            aria-label="Clear search"
            onClick={() => onSearch("")}
          >
            <XIcon aria-hidden />
          </button>
        ) : null}
      </label>
      <Seg
        label="Filter prompts"
        value={branded}
        onChange={onBranded}
        options={[
          { value: BrandedFilter.All, label: "All" },
          { value: BrandedFilter.NonBranded, label: "Non-branded" },
          { value: BrandedFilter.Branded, label: "Branded" },
          { value: BrandedFilter.Excluded, label: "Excluded" },
        ]}
      />
    </>
  );
}

/**
 * Tracked prompts grouped by topic. Each AI model gets a narrow column with
 * one mark for what its latest answer did for you, so a row reads at a glance;
 * the rates and the competitors named sum the row up.
 */
export function PromptTable({
  projectId,
  onOpen,
  edit,
  prompts,
  topics,
  search,
  branded,
  engines,
  rows,
  metricRows,
  loading,
  metricsLoading,
  onClearFilters,
}: {
  projectId?: string;
  onOpen?: (prompt: AiPrompt) => void;
  edit?: {
    scheduled: boolean;
    pending: boolean;
    onEdit: (prompt: AiPrompt) => void;
    onReduce: (patch: AiTrackerPatch) => void;
    onReview: (patch: AiTrackerPatch) => void;
  };
  /** Unarchived prompts; topic pause and archive act on all of them. */
  prompts: AiPrompt[];
  topics: string[];
  search: string;
  branded: BrandedFilter;
  engines: AiEngine[];
  rows: AiObservationRow[] | undefined;
  metricRows: AiObservationRow[] | undefined;
  metricsLoading: boolean;
  /** The run's answers are still loading; prompts show before their rates. */
  loading: boolean;
  onClearFilters: () => void;
}) {
  const [collapsed, setCollapsed] = useState<string[]>([]);
  const [sort, setSort] = useState<Sort>(null);
  const [archiving, setArchiving] = useState<{
    kind: "prompt" | "topic";
    name: string;
    promptIds: string[];
  } | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);

  const matches = (prompt: AiPrompt) => promptMatches(prompt, search, branded);
  // One lookup per prompt: a full run is 4,000 rows for 1,000 prompts.
  const rowsByPrompt = useMemo(
    () => groupByProp(rows ?? [], "promptId"),
    [rows],
  );
  const rowsFor = (ids: string[]) =>
    ids.flatMap((id) => rowsByPrompt[id] ?? []);
  // null: no answers to rate, which sorts last either way.
  const sortValue = (prompt: AiPrompt) => {
    if (!sort) return 0;
    const own = rowsFor([prompt.id]);
    if (sort.field === "competitors")
      return own.length ? namedCompetitors(own).length : null;
    const r = rates(own);
    return r.eligible ? r[sort.field] / r.eligible : null;
  };
  const toggleSort = (field: SortField) =>
    setSort((current) =>
      current?.field !== field
        ? { field, dir: "desc" }
        : current.dir === "desc"
          ? { field, dir: "asc" }
          : null,
    );
  const actions: RowActions | undefined = edit && {
    scheduled: edit.scheduled,
    pending: edit.pending,
    onToggleMetrics: ({ id, text, excludeFromMetrics }) =>
      edit.onReduce({
        prompts: [{ id, text, excludeFromMetrics: !excludeFromMetrics }],
      }),
    // Resuming adds answers, so it goes through a cost review; pausing doesn't.
    onTogglePause: (targets, paused) => {
      const patch = {
        prompts: targets.map((prompt) => ({
          id: prompt.id,
          text: prompt.text,
          paused,
        })),
      };
      if (paused) edit.onReduce(patch);
      else edit.onReview(patch);
    },
    onArchive: (kind, name, promptIds) =>
      setArchiving({ kind, name, promptIds }),
  };

  // Narrow tables drop the competitors, then the cited rate, and pack the
  // model columns tighter; the marks are what a row is read by, so they stay.
  const boxRef = useRef<HTMLDivElement>(null);
  const width = useWidth(boxRef);
  const columns: PromptColumns = {
    engines,
    cited: width >= 560,
    competitors: Boolean(projectId) && width >= 760,
  };
  const tracks = [
    // The prompt takes the spare width, so the table ends at its last column.
    width >= 560 ? "minmax(240px, 1fr)" : "minmax(0, 1fr)",
    ...engines.map(() =>
      width >= 640 ? "40px" : width >= 440 ? "32px" : "26px",
    ),
    width >= 560 ? "92px" : "64px",
    columns.cited ? "80px" : null,
    columns.competitors ? "132px" : null,
    edit ? (width >= 440 ? "44px" : "36px") : null,
  ]
    .filter(Boolean)
    .join(" ");

  if (!prompts.some(matches))
    return (
      <div className="o-msg o-msg-divider">
        <span className="o-ic">
          <MagnifyingGlassIcon aria-hidden />
        </span>
        <h3>No prompts match</h3>
        <p>
          {search
            ? `Nothing tracked contains “${search}”.`
            : "No tracked prompts match this filter."}
        </p>
        <div className="o-actions">
          <button
            type="button"
            className="o-btn o-btn-secondary o-sm"
            onClick={onClearFilters}
          >
            Clear filters
          </button>
        </div>
      </div>
    );

  const header = (field: SortField, label: string, help: string) => (
    <span role="columnheader">
      <button
        type="button"
        className={field === "competitors" ? "o-th" : "o-th o-num"}
        title={help}
        aria-sort={
          sort?.field !== field
            ? undefined
            : sort.dir === "asc"
              ? "ascending"
              : "descending"
        }
        onClick={() => toggleSort(field)}
      >
        {field === "competitors" ? null : <ArrowDownIcon aria-hidden />}
        {label}
        {field === "competitors" ? <ArrowDownIcon aria-hidden /> : null}
      </button>
    </span>
  );

  return (
    <>
      <div
        ref={boxRef}
        className="o-tbl av-ptbl"
        role="table"
        aria-label="Tracked prompts"
        style={cssVars({ "--cols": tracks })}
      >
        <div className="o-thead" role="row">
          <span role="columnheader">
            <span className="o-th o-static av-prompt-th">Prompt</span>
          </span>
          {engines.map((engine) => (
            <span key={engine} role="columnheader" className="av-eng-th">
              <Tooltip>
                <TooltipTrigger
                  delay={100}
                  render={<span className="o-th o-static" />}
                  aria-label={AI_ENGINE_LABELS[engine]}
                >
                  <EngineMark engine={engine} />
                </TooltipTrigger>
                <TooltipContent>{AI_ENGINE_LABELS[engine]}</TooltipContent>
              </Tooltip>
            </span>
          ))}
          {header(
            "mentioned",
            width >= 560 ? "Mentioned" : "Named",
            "Share of answers in the latest run that name your brand",
          )}
          {columns.cited
            ? header(
                "cited",
                "Cited",
                "Share of answers in the latest run that cite your site",
              )
            : null}
          {columns.competitors
            ? header(
                "competitors",
                "Competitors",
                "Competitors the latest answers name",
              )
            : null}
          {edit && (
            <span role="columnheader">
              <span className="o-sr">Actions</span>
            </span>
          )}
        </div>
        {topics.map((topic) => {
          const topicPrompts = prompts.filter(
            (prompt) => prompt.topic === topic,
          );
          const shown = topicPrompts.filter(matches);
          if (!shown.length) return null;
          const open = !collapsed.includes(topic);
          const ordered = sort
            ? sortList(shown, (a, b) => {
                const x = sortValue(a);
                const y = sortValue(b);
                if (x === null || y === null)
                  return Number(x === null) - Number(y === null);
                return (x - y) * (sort.dir === "asc" ? 1 : -1);
              })
            : shown;
          return (
            <div key={topic} role="rowgroup" className="o-tbody av-group">
              <TopicRow
                topic={topic}
                prompts={topicPrompts}
                shownCount={shown.length}
                rows={
                  metricRows?.filter(
                    (row) =>
                      !row.excludeFromMetrics &&
                      shown.some((prompt) => prompt.id === row.promptId),
                  ) ?? []
                }
                loading={metricsLoading}
                open={open}
                onToggle={() =>
                  setCollapsed((names) =>
                    open
                      ? [...names, topic]
                      : names.filter((name) => name !== topic),
                  )
                }
                columns={columns}
                actions={actions}
                onRename={() => setRenaming(topic)}
              />
              {open
                ? ordered.map((prompt) => (
                    <PromptRow
                      key={prompt.id}
                      projectId={projectId}
                      onOpen={onOpen}
                      prompt={prompt}
                      rows={rowsFor([prompt.id])}
                      loading={loading}
                      columns={columns}
                      actions={actions}
                      onEdit={() => edit?.onEdit(prompt)}
                    />
                  ))
                : null}
            </div>
          );
        })}
      </div>
      {edit && renaming && (
        <RenameTopicDialog
          topic={renaming}
          onClose={() => setRenaming(null)}
          onRename={(name) => {
            // A topic is the name its prompts share, so renaming moves them.
            edit.onReduce({
              prompts: prompts
                .filter((prompt) => prompt.topic === renaming)
                .map((prompt) => ({
                  id: prompt.id,
                  text: prompt.text,
                  topic: name,
                })),
            });
            setRenaming(null);
          }}
        />
      )}
      {edit && archiving && (
        <ConfirmAction
          title={`Archive ${archiving.kind}?`}
          confirmLabel="Archive"
          onConfirm={() => {
            edit.onReduce({ archivePromptIds: archiving.promptIds });
            setArchiving(null);
          }}
          onClose={() => setArchiving(null)}
        >
          {archiving.kind === "topic"
            ? `This stops tracking every prompt in "${archiving.name}".`
            : `This stops tracking "${archiving.name}".`}{" "}
          You can't view archived prompts yet. Their answer history is kept and
          returns if you add the same prompt again.
        </ConfirmAction>
      )}
    </>
  );
}
