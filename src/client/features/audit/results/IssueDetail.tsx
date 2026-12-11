import { Fragment } from "react";
import {
  WarningIcon,
  ArrowSquareOutIcon,
  TreeStructureIcon,
} from "@phosphor-icons/react";
import {
  CopyButton,
  cssVars,
  fmtInt,
  Spinner,
} from "@/client/components/optic";
import {
  describeIssue,
  displayPath,
  fetchIssueRows,
  useIssuePages,
  type AuditRef,
  type IssueGroup,
} from "@/client/features/audit/results/issueData";
import {
  ISSUE_PROMPT_PAGES,
  isCrawlStop,
  issuePrompt,
} from "@/client/features/audit/results/fixPrompt";
import { CopyPromptButton } from "@/client/features/audit/results/CopyPromptButton";
import { SEVERITY_META, SeverityLabel } from "@/client/features/audit/display";

const URL_PATTERN = /(https?:\/\/[^\s)]+[^\s).,;:])/g;

/** Plain text with its URLs as links. */
export function Linked({ text }: { text: string }) {
  const parts = text.split(URL_PATTERN);
  return (
    <>
      {parts.map((part, index) =>
        index % 2 === 1 ? (
          <a
            key={index}
            className="o-link"
            href={part}
            target="_blank"
            rel="noreferrer"
          >
            {part.replace(/^https?:\/\//, "")}
          </a>
        ) : (
          <Fragment key={index}>{part}</Fragment>
        ),
      )}
    </>
  );
}

export function IssueDetail({
  auditRef,
  group,
  pageCount,
  canonicalHost,
  onShowPage,
}: {
  auditRef: AuditRef;
  group: IssueGroup;
  pageCount: number;
  canonicalHost: string;
  onShowPage: (url: string) => void;
}) {
  const query = useIssuePages(auditRef, group.issueType);
  const rows = query.data?.pages.flat() ?? [];
  const share = pageCount > 0 ? Math.min(1, group.count / pageCount) : 0;

  const allRows = async () =>
    rows.length >= group.count
      ? rows
      : await fetchIssueRows(auditRef, group.issueType);

  const buildPrompt = async () =>
    issuePrompt(
      { ...auditRef, canonicalHost, pageCount },
      group,
      rows.length >= group.count
        ? rows
        : await fetchIssueRows(auditRef, group.issueType, ISSUE_PROMPT_PAGES),
    );

  return (
    <article className="o-idetail" aria-labelledby="issue-title">
      <header className="o-idetail-head">
        <div className="o-idetail-meta">
          <SeverityLabel severity={group.severity} />
          <span className="o-tnum">
            {fmtInt(group.count)} of {fmtInt(pageCount)}{" "}
            {pageCount === 1 ? "page" : "pages"}
          </span>
        </div>
        <h3 id="issue-title">{group.title}</h3>
        {/* A stopped crawl is about the audit, not the site: nothing to hand
            to a coding agent. */}
        {isCrawlStop(group.issueType) ? null : (
          <CopyPromptButton
            className="o-open"
            build={buildPrompt}
            title="Copy a prompt for your AI coding agent to fix this issue on every affected page"
          />
        )}
        <span
          className="o-share"
          aria-hidden
          style={cssVars({
            "--w": `${Math.max(share * 100, 1.5)}%`,
            "--c": SEVERITY_META[group.severity].color,
          })}
        />
      </header>
      {group.explanation ? (
        <p className="o-explain">{group.explanation}</p>
      ) : null}
      {group.howToFix ? (
        <div className="o-fix">
          <b>How to fix</b>
          <p>
            <Linked text={group.howToFix} />
          </p>
        </div>
      ) : null}

      <section className="o-affected" aria-labelledby="affected-title">
        <div className="o-sub-head">
          <h4 className="o-sub-title" id="affected-title">
            Affected pages
            <span className="o-count o-tnum">{fmtInt(group.count)}</span>
          </h4>
          <CopyButton
            variant="quiet"
            label="Copy URLs"
            successMessage={`Copied ${fmtInt(group.count)} ${group.count === 1 ? "URL" : "URLs"}`}
            loadFailed="Couldn't load the URLs. Try again."
            value={async () =>
              (await allRows()).map((row) => row.pageUrl).join("\n")
            }
          />
        </div>
        {query.isPending ? (
          <AffectedGhost rows={Math.min(group.count, 4)} />
        ) : query.isError && rows.length === 0 ? (
          <div className="o-error-strip o-inline-error" role="alert">
            <WarningIcon aria-hidden />
            <span>Couldn't load the affected pages.</span>
            <button
              type="button"
              className="o-btn o-btn-secondary o-sm"
              onClick={() => void query.refetch()}
            >
              Try again
            </button>
          </div>
        ) : (
          <ul className="o-urls">
            {rows.map((row) => {
              const detail = describeIssue(
                row.issueType,
                row.detailsJson,
                canonicalHost,
              );
              return (
                <li key={row.id}>
                  <div className="o-url-main">
                    <a
                      href={row.pageUrl}
                      target="_blank"
                      rel="noreferrer"
                      title={row.pageUrl}
                    >
                      <span>{displayPath(row.pageUrl, canonicalHost)}</span>
                      <ArrowSquareOutIcon aria-hidden />
                    </a>
                    {detail ? (
                      <span className="o-url-detail" title={detail}>
                        {detail}
                      </span>
                    ) : null}
                  </div>
                  <button
                    type="button"
                    className="o-btn o-btn-quiet o-sm o-icon-btn o-url-act"
                    aria-label={`Every issue on ${displayPath(row.pageUrl, canonicalHost)}`}
                    title="Every issue on this page"
                    onClick={() => onShowPage(row.pageUrl)}
                  >
                    <TreeStructureIcon aria-hidden />
                  </button>
                </li>
              );
            })}
          </ul>
        )}
        {query.hasNextPage ? (
          <div className="o-list-more">
            <button
              type="button"
              className="o-btn o-btn-quiet o-sm"
              disabled={query.isFetchingNextPage}
              onClick={() => void query.fetchNextPage()}
            >
              {query.isFetchingNextPage ? <Spinner size="xs" /> : null}
              Show more · {fmtInt(group.count - rows.length)} left
            </button>
          </div>
        ) : null}
      </section>
    </article>
  );
}

function AffectedGhost({ rows }: { rows: number }) {
  return (
    <ul className="o-urls" aria-busy aria-label="Loading affected pages">
      {Array.from({ length: Math.max(rows, 1) }, (_, index) => (
        <li key={index} aria-hidden>
          <div className="o-url-main">
            <span className="o-ghost" style={{ width: `${40 + index * 9}%` }} />
            <span
              className="o-ghost"
              style={{ width: `${62 - index * 7}%`, height: 6, marginTop: 8 }}
            />
          </div>
        </li>
      ))}
    </ul>
  );
}
