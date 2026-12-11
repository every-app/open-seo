import { ArrowSquareOutIcon } from "@phosphor-icons/react";
import { fmtInt, type GridColumn } from "@/client/components/optic";
import type { PageRow } from "@/client/features/audit/results/AuditResultsTableFilterLogic";
import { displayPath } from "@/client/features/audit/results/issueData";
import {
  fmtMs,
  HttpCode,
  SeverityTally,
} from "@/client/features/audit/display";
import type { IssueSeverity } from "@/shared/audit-issues";

function isRedirect(row: PageRow) {
  return (
    row.statusCode !== null && row.statusCode >= 300 && row.statusCode < 400
  );
}

/** Redirects and failed fetches have no content, so zero counts mean nothing. */
function hasAnalyzedContent(row: PageRow) {
  return row.fetchClass === "ok" && !isRedirect(row);
}

/** The pages table's columns. Issues shows once the audit's issues are loaded. */
export function pageColumns(
  canonicalHost: string,
  issueCounts: Map<string, Record<IssueSeverity, number>> | null,
): GridColumn<PageRow>[] {
  return [
    {
      id: "url",
      header: "Page",
      width: "minmax(140px, 1.1fr)",
      sortable: true,
      cell: (row) => (
        <a
          className="o-cell-link"
          href={row.url}
          target="_blank"
          rel="noopener noreferrer"
          title={row.url}
          onClick={(event) => event.stopPropagation()}
        >
          <span>{displayPath(row.url, canonicalHost)}</span>
          <ArrowSquareOutIcon aria-hidden />
        </a>
      ),
    },
    {
      id: "statusCode",
      header: "Status",
      width: "84px",
      sortable: true,
      cell: (row) => (
        <HttpCode code={row.statusCode} failed={row.fetchClass === "error"} />
      ),
    },
    {
      id: "title",
      header: "Title",
      width: "minmax(180px, 1.4fr)",
      sortable: true,
      hideBelow: 560,
      cell: (row) => {
        if (isRedirect(row)) {
          return (
            <span className="o-muted-cell">
              →{" "}
              {row.redirectUrl
                ? displayPath(row.redirectUrl, canonicalHost)
                : "redirect"}
            </span>
          );
        }
        if (row.title) return <span title={row.title}>{row.title}</span>;
        // Red only when flagged: a 200 that isn't HTML has no title.
        return row.missingTitle ? (
          <span className="o-missing">Missing</span>
        ) : (
          <span className="o-nil">–</span>
        );
      },
    },
    ...(issueCounts
      ? [
          {
            id: "issues",
            header: "Issues",
            help: "Issues on this page, by severity",
            width: "132px",
            cell: (row: PageRow) => {
              const counts = issueCounts.get(row.url);
              return counts ? (
                <SeverityTally counts={counts} />
              ) : (
                <span className="o-nil">–</span>
              );
            },
          },
        ]
      : []),
    {
      id: "h1Count",
      header: "H1",
      help: "H1 headings on the page",
      width: "64px",
      align: "end",
      sortable: true,
      hideBelow: 1200,
      cell: (row) =>
        hasAnalyzedContent(row) ? (
          fmtInt(row.h1Count)
        ) : (
          <span className="o-nil">–</span>
        ),
    },
    {
      id: "wordCount",
      header: "Words",
      width: "84px",
      align: "end",
      sortable: true,
      hideBelow: 600,
      cell: (row) =>
        hasAnalyzedContent(row) ? (
          fmtInt(row.wordCount)
        ) : (
          <span className="o-nil">–</span>
        ),
    },
    {
      id: "images",
      header: "Images",
      help: "Images on the page; in amber, how many have no alt text",
      width: "96px",
      align: "end",
      sortable: true,
      hideBelow: 960,
      cell: (row) => {
        if (!hasAnalyzedContent(row)) return <span className="o-nil">–</span>;
        return row.imagesMissingAlt > 0 ? (
          <span
            className="o-warn-text"
            title={`${row.imagesMissingAlt} of ${row.imagesTotal} images have no alt text`}
          >
            {fmtInt(row.imagesMissingAlt)}
            <span className="o-of"> / {fmtInt(row.imagesTotal)}</span>
          </span>
        ) : (
          fmtInt(row.imagesTotal)
        );
      },
    },
    {
      id: "responseTimeMs",
      header: "Response",
      help: "How long the server took to answer",
      width: "96px",
      align: "end",
      sortable: true,
      hideBelow: 680,
      cell: (row) =>
        row.responseTimeMs ? (
          fmtMs(row.responseTimeMs)
        ) : (
          <span className="o-nil">–</span>
        ),
    },
  ];
}
