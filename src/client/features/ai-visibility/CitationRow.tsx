import type { ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { CaretRightIcon, ArrowSquareOutIcon } from "@phosphor-icons/react";
import { safeHttpUrl } from "@/shared/safe-url";
import {
  AI_ENGINE_LABELS,
  type AiEngine,
  type AiPrompt,
  type AiSourceRow,
} from "@/shared/ai-visibility";

const OWNER_LABEL: Record<AiSourceRow["ownership"], string> = {
  own: "Yours",
  competitor: "Competitor",
  other: "Third party",
};

export function Th({
  children,
  end = false,
  help,
}: {
  children: ReactNode;
  end?: boolean;
  help?: string;
}) {
  return (
    <span role="columnheader">
      <span
        className={end ? "o-th o-static o-num" : "o-th o-static"}
        title={help}
      >
        {children}
      </span>
    </span>
  );
}

export function SourceRow({
  projectId,
  row,
  prompts,
  engines,
  owner,
  promptCount,
  selectedEngines,
  expanded,
  onToggle,
}: {
  projectId: string;
  row: AiSourceRow;
  prompts: AiPrompt[];
  engines: AiEngine[];
  owner: boolean;
  promptCount: boolean;
  selectedEngines: AiEngine[];
  expanded: boolean;
  onToggle: () => void;
}) {
  const url = safeHttpUrl(row.url || `https://${row.domain}`);
  const name = row.title || row.url || row.domain;
  const path = row.url
    ? row.url.replace(/^https?:\/\/(www\.)?/, "")
    : row.domain;
  return (
    <>
      <div
        className="o-row av-srow"
        role="row"
        data-open={expanded ? "" : undefined}
        aria-expanded={expanded}
        onClick={onToggle}
        onKeyDown={(event) => {
          if (event.key === "Enter" && event.target === event.currentTarget) {
            event.preventDefault();
            onToggle();
          }
        }}
        tabIndex={0}
      >
        <span className="o-cell av-chev" role="cell">
          <CaretRightIcon aria-hidden data-open={expanded ? "" : undefined} />
        </span>
        <span className="o-cell" role="cell">
          <span className="av-source">
            <span className="av-source-text">
              <span className="av-source-title" title={name}>
                {name}
              </span>
              <span className="av-source-url" title={path}>
                {path}
              </span>
            </span>
            {url ? (
              <a
                href={url}
                target="_blank"
                rel="noreferrer noopener"
                className="o-btn o-btn-quiet o-sm o-icon-btn av-ext"
                aria-label={`Open ${name}`}
                onClick={(event) => event.stopPropagation()}
              >
                <ArrowSquareOutIcon aria-hidden />
              </a>
            ) : null}
          </span>
        </span>
        {owner ? (
          <span className="o-cell" role="cell">
            <span className="av-owner" data-owner={row.ownership}>
              {OWNER_LABEL[row.ownership]}
            </span>
          </span>
        ) : null}
        <span className="o-cell o-num" role="cell">
          {row.answerCount}
        </span>
        {promptCount ? (
          <span className="o-cell o-num" role="cell">
            {row.promptCount}
          </span>
        ) : null}
        {engines.map((engine) => {
          const count = row.engines.find(
            (item) => item.engine === engine,
          )?.answerCount;
          const counted = selectedEngines.includes(engine);
          return (
            <span
              key={engine}
              className="o-cell o-num"
              role="cell"
              title={`${AI_ENGINE_LABELS[engine]}: ${count ?? 0} ${count === 1 ? "answer" : "answers"}`}
            >
              {count && counted ? count : <span className="o-nil">–</span>}
            </span>
          );
        })}
      </div>
      {expanded ? (
        <div className="av-cited-in" role="row">
          <span role="cell">
            <span className="av-cited-h">
              Cited in answers to {prompts.length}{" "}
              {prompts.length === 1 ? "prompt" : "prompts"}
            </span>
            <ul>
              {prompts.map((prompt) => (
                <li key={prompt.id}>
                  <Link
                    to="/p/$projectId/ai-visibility/prompts/$promptId"
                    params={{ projectId, promptId: prompt.id }}
                    data-ph-mask
                  >
                    {prompt.text}
                    <CaretRightIcon aria-hidden />
                  </Link>
                </li>
              ))}
            </ul>
          </span>
        </div>
      ) : null}
    </>
  );
}
