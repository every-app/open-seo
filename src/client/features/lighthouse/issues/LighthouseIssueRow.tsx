import { useId, useState, type ReactNode } from "react";
import { CaretRightIcon, ArrowSquareOutIcon } from "@phosphor-icons/react";
import { SeverityLabel } from "@/client/features/audit/display";
import type { LighthouseIssue } from "./types";
import { categoryLabel } from "./utils";

/** One Lighthouse finding. Opening it shows what it means and where. */
export function LighthouseIssueRow({
  issue,
  showCategory,
}: {
  issue: LighthouseIssue;
  showCategory: boolean;
}) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const hasDetails = !!(issue.description || issue.items.length > 0);
  const impact = [
    issue.impactMs ? formatMs(issue.impactMs) : null,
    issue.impactBytes ? formatBytes(issue.impactBytes) : null,
  ]
    .filter(Boolean)
    .join("\u2002·\u2002");

  return (
    <li className="o-lh-item" data-open={open ? "" : undefined}>
      <button
        type="button"
        className="o-lh-row"
        aria-expanded={hasDetails ? open : undefined}
        aria-controls={hasDetails ? panelId : undefined}
        disabled={!hasDetails}
        onClick={() => setOpen((value) => !value)}
      >
        <SeverityLabel severity={issue.severity} />
        <span className="o-lh-title">
          <b>{issue.title}</b>
          {issue.displayValue ? <small>{issue.displayValue}</small> : null}
        </span>
        {showCategory ? (
          <span className="o-lh-cat">{categoryLabel(issue.category)}</span>
        ) : null}
        <span className="o-lh-impact o-tnum" title="Estimated savings">
          {impact}
        </span>
        <span className="o-lh-chev" aria-hidden>
          {hasDetails ? <CaretRightIcon /> : null}
        </span>
      </button>
      {open && hasDetails ? (
        <div className="o-lh-detail" id={panelId}>
          {issue.description ? (
            <p>{renderInlineMarkdown(issue.description)}</p>
          ) : null}
          {issue.score != null ? (
            <p className="o-lh-score o-tnum">
              Lighthouse audit score {issue.score}
            </p>
          ) : null}
          {issue.items.length > 0 ? (
            <>
              <h4>
                Affected items
                <span className="o-count o-tnum">{issue.items.length}</span>
              </h4>
              <ul className="o-lh-items">
                {issue.items.map((item, index) => (
                  <li key={`${issue.auditKey}-${index}`}>
                    <code>{item}</code>
                  </li>
                ))}
              </ul>
            </>
          ) : null}
        </div>
      ) : null}
    </li>
  );
}

function formatMs(ms: number) {
  if (ms >= 1000) return `${(ms / 1000).toFixed(1)} s`;
  return `${Math.round(ms)} ms`;
}

function formatBytes(bytes: number) {
  if (bytes === 0) return "0 B";
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${bytes} B`;
}

function renderInlineMarkdown(markdown: string): ReactNode {
  const linkPattern = /\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g;
  const nodes: ReactNode[] = [];
  let cursor = 0;
  let match = linkPattern.exec(markdown);

  while (match) {
    const [raw, label, href] = match;
    const index = match.index;
    if (index > cursor) nodes.push(markdown.slice(cursor, index));
    nodes.push(
      <a
        key={`${href}-${index}`}
        className="o-link"
        href={href}
        target="_blank"
        rel="noopener noreferrer"
      >
        {label}
        <ArrowSquareOutIcon aria-hidden />
      </a>,
    );
    cursor = index + raw.length;
    match = linkPattern.exec(markdown);
  }
  if (cursor < markdown.length) nodes.push(markdown.slice(cursor));
  return nodes.length ? nodes : markdown;
}
