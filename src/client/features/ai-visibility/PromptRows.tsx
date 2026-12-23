import type { ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { CaretRightIcon } from "@phosphor-icons/react";
import { sort } from "remeda";
import { cn } from "cn";
import {
  AI_ENGINE_LABELS,
  type AiEngine,
  type AiObservationRow,
  type AiPrompt,
} from "@/shared/ai-visibility";
import { summarizeAiBrands } from "@/shared/ai-visibility-results";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/client/components/ui/tooltip";
import { answerResult, answerResultLabel, Pct, pct, ResultMark } from "./marks";
import { PromptActionsMenu } from "./PromptActions";
import { Favicon } from "@/client/components/optic";

/** Which of the table's optional columns fit. */
export type PromptColumns = {
  engines: AiEngine[];
  cited: boolean;
  competitors: boolean;
};

/** What a row's menu does; the table owns the dialogs behind it. */
export type RowActions = {
  scheduled: boolean;
  pending: boolean;
  onToggleMetrics: (prompt: AiPrompt) => void;
  onTogglePause: (prompts: AiPrompt[], paused: boolean) => void;
  onArchive: (kind: "prompt" | "topic", name: string, ids: string[]) => void;
};

/**
 * The tracker state knows earlier runs; answers arriving in the current run
 * unlock a prompt before the state refreshes.
 */
export function promptHasResults(
  prompt: AiPrompt,
  rows: AiObservationRow[] | undefined,
) {
  return (
    prompt.hasResults ||
    !!rows?.some(
      (row) => row.promptId === prompt.id && row.answerStatus === "answered",
    )
  );
}

/** Mention and owned-citation counts over answered collections. */
export function rates(rows: AiObservationRow[]) {
  const eligible = rows.filter(
    (row) =>
      row.answerStatus === "answered" && row.brands.some((brand) => brand.own),
  );
  const count = (kind: "mentioned" | "cited") =>
    eligible.filter((row) =>
      row.brands.some((brand) => brand.own && brand[kind]),
    ).length;
  return {
    eligible: eligible.length,
    mentioned: count("mentioned"),
    cited: count("cited"),
  };
}

/** Competitors these answers name, most named first. */
export function namedCompetitors(rows: AiObservationRow[]) {
  return sort(
    summarizeAiBrands(rows).filter((brand) => !brand.own && brand.mentions > 0),
    (a, b) => b.mentions - a.mentions,
  );
}

/** A topic's group row: name, count, rolled-up rates and its own menu. */
export function TopicRow({
  topic,
  prompts,
  shownCount,
  rows,
  loading,
  open,
  onToggle,
  columns,
  actions,
  onRename,
}: {
  topic: string;
  /** Every prompt in the topic; pause and archive act on all of them. */
  prompts: AiPrompt[];
  shownCount: number;
  /** Answers of the prompts shown. */
  rows: AiObservationRow[];
  loading: boolean;
  open: boolean;
  onToggle: () => void;
  columns: PromptColumns;
  actions?: RowActions;
  onRename: () => void;
}) {
  const paused = prompts.every((prompt) => prompt.paused);
  const r = rates(rows);
  return (
    <div className="o-row o-row-static av-topic" role="row">
      {/* The topic spans the model columns, which it leaves empty. */}
      <span
        className="o-cell"
        role="cell"
        style={{ gridColumn: `span ${columns.engines.length + 1}` }}
      >
        <button
          type="button"
          className="av-topic-btn"
          aria-expanded={open}
          onClick={onToggle}
        >
          <CaretRightIcon aria-hidden data-open={open ? "" : undefined} />
          <span className="av-topic-name">{topic}</span>
          <span className="av-topic-count">{shownCount}</span>
          {paused ? <span className="av-pill">Paused</span> : null}
        </button>
      </span>
      <RateCells rates={r} loading={loading} cited={columns.cited} />
      {columns.competitors ? (
        <span className="o-cell" role="cell">
          <CompetitorStack rows={rows} loading={loading} />
        </span>
      ) : null}
      {actions && (
        <span className="o-cell o-act" role="cell">
          <PromptActionsMenu
            label={`Actions for topic ${topic}`}
            kind="topic"
            paused={paused}
            scheduled={actions.scheduled}
            pending={actions.pending}
            onEdit={onRename}
            onTogglePause={() => actions.onTogglePause(prompts, !paused)}
            onArchive={() =>
              actions.onArchive(
                "topic",
                topic,
                prompts.map((prompt) => prompt.id),
              )
            }
          />
        </span>
      )}
    </div>
  );
}

/**
 * One tracked prompt: its text, one mark per AI model, the rates and the
 * competitors named. Rows with answers open the prompt's page.
 */
export function PromptRow({
  projectId,
  onOpen,
  prompt,
  rows,
  allRows,
  loading,
  columns,
  actions,
  onEdit,
}: {
  projectId?: string;
  onOpen?: (prompt: AiPrompt) => void;
  prompt: AiPrompt;
  /** This prompt's answers in the run. */
  rows: AiObservationRow[];
  /** The whole run, to tell whether this prompt has any answer yet. */
  allRows: AiObservationRow[] | undefined;
  loading: boolean;
  columns: PromptColumns;
  actions?: RowActions;
  onEdit: () => void;
}) {
  const ready = promptHasResults(prompt, allRows);
  const running = !ready && rows.some((row) => row.status === "pending");
  const canOpen = ready && onOpen && projectId;
  return (
    <div
      className={cn("o-row av-prow", !canOpen && "o-row-static")}
      role="row"
      data-dim={ready ? undefined : ""}
      onClick={canOpen ? () => onOpen(prompt) : undefined}
    >
      <span className="o-cell av-pcell" role="cell">
        {canOpen ? (
          <Link
            to="/p/$projectId/ai-visibility/prompts/$promptId"
            params={{ projectId, promptId: prompt.id }}
            className="av-ptext"
            data-ph-mask
            title={prompt.text}
            // The row navigates too; this keeps new-tab clicks to one tab.
            onClick={(event) => event.stopPropagation()}
          >
            {prompt.text}
          </Link>
        ) : (
          <span className="av-ptext" data-ph-mask title={prompt.text}>
            {prompt.text}
          </span>
        )}
        <PromptTags
          excludeFromMetrics={prompt.excludeFromMetrics}
          branded={prompt.branded}
          paused={prompt.paused}
          notRun={!ready && !running}
        />
      </span>
      {columns.engines.map((engine) => {
        const result = answerResult(rows.find((row) => row.engine === engine));
        const label = `${AI_ENGINE_LABELS[engine]}: ${answerResultLabel(engine, result)}`;
        return (
          <span
            key={engine}
            className="o-cell av-mcell"
            role="cell"
            aria-label={label}
            title={label}
          >
            {loading ? (
              <span className="o-ghost av-ghost-dot" />
            ) : (
              <ResultMark result={result} />
            )}
          </span>
        );
      })}
      <RateCells rates={rates(rows)} loading={loading} cited={columns.cited} />
      {columns.competitors ? (
        <span className="o-cell" role="cell">
          <CompetitorStack rows={rows} loading={loading} />
        </span>
      ) : null}
      {actions && (
        <span
          className="o-cell o-act"
          role="cell"
          // Menu items portal out, but their clicks still bubble to the row.
          onClick={(event) => event.stopPropagation()}
        >
          <PromptActionsMenu
            label={`Actions for ${prompt.text}`}
            kind="prompt"
            excludeFromMetrics={prompt.excludeFromMetrics}
            onToggleMetrics={() => actions.onToggleMetrics(prompt)}
            paused={prompt.paused}
            scheduled={actions.scheduled}
            pending={actions.pending}
            onEdit={onEdit}
            onTogglePause={() =>
              actions.onTogglePause([prompt], !prompt.paused)
            }
            onArchive={() =>
              actions.onArchive("prompt", prompt.text, [prompt.id])
            }
          />
        </span>
      )}
    </div>
  );
}

/** Only states worth a word: the default (active, non-branded) has none. */
function PromptTags({
  excludeFromMetrics,
  branded,
  paused,
  notRun,
}: {
  excludeFromMetrics: boolean;
  branded: boolean;
  paused: boolean;
  notRun: boolean;
}) {
  const tags: ReactNode[] = [];
  // While collecting, the model columns show a pending dot per answer.
  if (notRun)
    tags.push(
      <span key="new" className="av-pill">
        Not run yet
      </span>,
    );
  if (paused)
    tags.push(
      <span key="paused" className="av-pill">
        Paused
      </span>,
    );
  if (excludeFromMetrics)
    tags.push(
      <span
        key="excluded"
        className="av-pill"
        title="Excluded from metrics on future checks"
      >
        Excluded
      </span>,
    );
  if (branded)
    tags.push(
      <span key="branded" className="av-pill" title="Names your brand">
        Branded
      </span>,
    );
  return tags.length ? <span className="av-ptags">{tags}</span> : null;
}

function RateCells({
  rates: r,
  loading,
  cited,
}: {
  rates: ReturnType<typeof rates>;
  loading: boolean;
  cited: boolean;
}) {
  const cell = (count: number) => (
    <span className="o-cell o-num" role="cell">
      {loading ? (
        <span className="o-ghost av-ghost-num" />
      ) : (
        <Pct
          value={pct(count, r.eligible)}
          title={
            r.eligible ? `${count} of ${r.eligible} answers` : "No answers yet"
          }
        />
      )}
    </span>
  );
  return (
    <>
      {cell(r.mentioned)}
      {cited ? cell(r.cited) : null}
    </>
  );
}

/** Favicons of the competitors these answers name, with counts on hover. */
function CompetitorStack({
  rows,
  loading,
}: {
  rows: AiObservationRow[];
  loading: boolean;
}) {
  if (loading) return <span className="o-ghost av-ghost-stack" />;
  const named = namedCompetitors(rows);
  if (!named.length) return <span className="o-nil">–</span>;
  const shown = named.slice(0, 3);
  const more = named.length - shown.length;
  return (
    <Tooltip>
      <TooltipTrigger
        delay={100}
        render={<span className="av-stack" />}
        aria-label={`Competitors named: ${named.map((brand) => brand.name).join(", ")}`}
      >
        {shown.map((brand) => (
          <Favicon key={brand.domain} domain={brand.domain} />
        ))}
        {more > 0 ? <span className="av-more">+{more}</span> : null}
      </TooltipTrigger>
      <TooltipContent className="max-w-none">
        <span className="av-tiplist">
          {named.slice(0, 8).map((brand) => (
            <span key={brand.domain}>
              <Favicon domain={brand.domain} />
              <span>{brand.name}</span>
              <b>
                {brand.mentions} of {brand.answers}
              </b>
            </span>
          ))}
          {named.length > 8 ? (
            <span className="av-tiplist-more">+{named.length - 8} more</span>
          ) : null}
        </span>
      </TooltipContent>
    </Tooltip>
  );
}
