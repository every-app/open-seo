import { Fragment, useRef, useState, type KeyboardEvent } from "react";
import {
  WarningIcon,
  CaretDownIcon,
  CheckCircleIcon,
  TreeStructureIcon,
  ArrowClockwiseIcon,
} from "@phosphor-icons/react";
import { fmtInt, SectionMessage, Spinner } from "@/client/components/optic";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/client/components/ui/dropdown-menu";
import {
  displayPath,
  usePagesWithIssues,
  type AuditRef,
  type IssueGroup,
} from "@/client/features/audit/results/issueData";
import { IssueDetail } from "@/client/features/audit/results/IssueDetail";
import { PageDetailSlot } from "@/client/features/audit/results/PageDetail";
import {
  SEVERITIES,
  SEVERITY_META,
  SeverityLabel,
  SeverityTally,
  errorText,
} from "@/client/features/audit/display";

export const PAGE_PREFIX = "page:";
const LIST_STEP = 100;

/**
 * Issues, two ways. By issue: every problem type, worst first, and what one
 * means, how to fix it, and where it is. By page: the pages with the most
 * serious problems first, and everything wrong with one page.
 */
export function IssuesView({
  auditRef,
  groups,
  issueCount,
  pageCount,
  canonicalHost,
  current,
  onCurrentChange,
}: {
  auditRef: AuditRef;
  groups: IssueGroup[];
  issueCount: number;
  pageCount: number;
  canonicalHost: string;
  /** An issue type, or `page:<url>`. */
  current: string | undefined;
  onCurrentChange: (next: string | undefined) => void;
}) {
  const byPage = current?.startsWith(PAGE_PREFIX) ?? false;

  if (groups.length === 0) {
    return (
      <SectionMessage icon={CheckCircleIcon} title="No issues found" divider />
    );
  }

  return (
    <div className="o-split">
      <div className="o-split-list">
        <div className="o-list-head">
          {byPage ? (
            <PageCount auditRef={auditRef} issueCount={issueCount} />
          ) : (
            <span className="o-list-count o-tnum">
              {fmtInt(groups.length)}{" "}
              {groups.length === 1 ? "issue type" : "issue types"}
            </span>
          )}
          <GroupByMenu
            value={byPage ? "page" : "issue"}
            onChange={(mode) =>
              onCurrentChange(mode === "page" ? PAGE_PREFIX : undefined)
            }
          />
        </div>
        {byPage ? (
          <PageList
            auditRef={auditRef}
            issueCount={issueCount}
            canonicalHost={canonicalHost}
            currentUrl={current?.slice(PAGE_PREFIX.length) || null}
            onSelect={(url) => onCurrentChange(PAGE_PREFIX + url)}
          />
        ) : (
          <IssueTypeList
            groups={groups}
            currentType={current ?? groups[0].issueType}
            pageCount={pageCount}
            onSelect={(issueType) => onCurrentChange(issueType)}
          />
        )}
      </div>
      <div className="o-split-detail" id="issue-detail">
        {byPage ? (
          <PageDetailSlot
            auditRef={auditRef}
            groups={groups}
            issueCount={issueCount}
            pageCount={pageCount}
            canonicalHost={canonicalHost}
            currentUrl={current?.slice(PAGE_PREFIX.length) || null}
            onShowIssue={(issueType) => onCurrentChange(issueType)}
          />
        ) : (
          <IssueDetail
            key={current ?? groups[0].issueType}
            auditRef={auditRef}
            group={
              groups.find((group) => group.issueType === current) ?? groups[0]
            }
            pageCount={pageCount}
            canonicalHost={canonicalHost}
            onShowPage={(url) => onCurrentChange(PAGE_PREFIX + url)}
          />
        )}
      </div>
    </div>
  );
}

type Grouping = "issue" | "page";
const GROUPINGS: { value: Grouping; label: string }[] = [
  { value: "issue", label: "Issue" },
  { value: "page", label: "Page" },
];

/**
 * How the list is grouped: a view option, so a quiet menu in the list's
 * header rather than a second row of tabs under the results tabs.
 */
function GroupByMenu({
  value,
  onChange,
}: {
  value: Grouping;
  onChange: (value: Grouping) => void;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <button type="button" className="o-btn o-btn-quiet o-sm o-groupby" />
        }
      >
        <span className="o-groupby-k">Group by</span>
        {GROUPINGS.find((option) => option.value === value)?.label}
        <CaretDownIcon aria-hidden />
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        sideOffset={6}
        className="o-area-audit-pop o-groupby-menu"
      >
        <DropdownMenuRadioGroup
          value={value}
          onValueChange={(next: Grouping) => onChange(next)}
        >
          {GROUPINGS.map((option) => (
            <DropdownMenuRadioItem key={option.value} value={option.value}>
              {option.label}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** "6 pages with issues", once the issues are grouped by page. */
function PageCount({
  auditRef,
  issueCount,
}: {
  auditRef: AuditRef;
  issueCount: number;
}) {
  const { pages } = usePagesWithIssues(auditRef, issueCount);
  if (!pages) return <span className="o-list-count">Pages</span>;
  return (
    <span className="o-list-count o-tnum">
      {fmtInt(pages.length)} {pages.length === 1 ? "page" : "pages"} with issues
    </span>
  );
}

/** Up and down move through a list of row buttons, and open the row. */
function useRowKeys() {
  const ref = useRef<HTMLDivElement>(null);
  const onKeyDown = (event: KeyboardEvent) => {
    const step = { ArrowDown: 1, ArrowUp: -1, j: 1, k: -1 }[event.key];
    if (!step || !ref.current) return;
    const rows = [
      ...ref.current.querySelectorAll<HTMLButtonElement>("button.o-irow"),
    ];
    const index = rows.findIndex((row) => row === document.activeElement);
    const next = rows[Math.max(0, Math.min(rows.length - 1, index + step))];
    if (!next) return;
    event.preventDefault();
    next.focus();
    next.click();
  };
  return { ref, onKeyDown };
}

/** On one column, the detail sits under the list: bring it into view. */
function revealDetail() {
  const detail = document.getElementById("issue-detail");
  if (!detail) return;
  if (detail.offsetTop > (detail.parentElement?.offsetTop ?? 0) + 4) {
    detail.scrollIntoView({ block: "start", behavior: "smooth" });
  }
}

function IssueTypeList({
  groups,
  currentType,
  pageCount,
  onSelect,
}: {
  groups: IssueGroup[];
  currentType: string;
  pageCount: number;
  onSelect: (issueType: string) => void;
}) {
  const keys = useRowKeys();
  const sections = SEVERITIES.map((severity) => ({
    severity,
    groups: groups.filter((group) => group.severity === severity),
  })).filter((section) => section.groups.length > 0);

  return (
    <div
      ref={keys.ref}
      className="o-ilist"
      role="list"
      aria-label="Issue types"
      onKeyDown={keys.onKeyDown}
    >
      {sections.map((section) => (
        <Fragment key={section.severity}>
          <h3 className="o-isec">
            <SeverityLabel severity={section.severity}>
              {SEVERITY_META[section.severity].plural}
            </SeverityLabel>
            <span className="o-isec-n o-tnum">
              {fmtInt(section.groups.length)}{" "}
              {section.groups.length === 1 ? "type" : "types"}
            </span>
          </h3>
          {section.groups.map((group) => {
            const on = group.issueType === currentType;
            return (
              <button
                key={group.issueType}
                type="button"
                role="listitem"
                className="o-irow"
                aria-current={on ? "true" : undefined}
                onClick={() => {
                  onSelect(group.issueType);
                  revealDetail();
                }}
              >
                <i className="o-row-lens" aria-hidden />
                <span className="o-irow-t">{group.title}</span>
                <span
                  className="o-irow-n o-tnum"
                  title={`${fmtInt(group.count)} of ${fmtInt(pageCount)} pages`}
                >
                  {fmtInt(group.count)}
                  <span className="o-sr"> pages</span>
                </span>
              </button>
            );
          })}
        </Fragment>
      ))}
    </div>
  );
}

function PageList({
  auditRef,
  issueCount,
  canonicalHost,
  currentUrl,
  onSelect,
}: {
  auditRef: AuditRef;
  issueCount: number;
  canonicalHost: string;
  currentUrl: string | null;
  onSelect: (url: string) => void;
}) {
  const keys = useRowKeys();
  const { query, pages, tooMany } = usePagesWithIssues(auditRef, issueCount);
  const [shown, setShown] = useState(LIST_STEP);

  if (tooMany) {
    return (
      <SectionMessage
        icon={TreeStructureIcon}
        title="Too many issues to group here"
        compact
      >
        This audit found {fmtInt(issueCount)} issues. Export them to group by
        page in a spreadsheet, or open a page's issues from the Pages tab.
      </SectionMessage>
    );
  }
  if (query.isError) {
    return (
      <SectionMessage
        icon={WarningIcon}
        tone="bad"
        title="Couldn't group the issues"
        compact
        actions={
          <button
            type="button"
            className="o-btn o-btn-secondary o-sm"
            onClick={() => void query.refetch()}
          >
            <ArrowClockwiseIcon aria-hidden />
            Try again
          </button>
        }
      >
        {errorText(query.error, "Something went wrong.")}
      </SectionMessage>
    );
  }
  if (!pages) {
    return (
      <div className="o-load-line" role="status">
        <Spinner />
        <span>Grouping {fmtInt(issueCount)} issues by page</span>
      </div>
    );
  }

  const active = currentUrl ?? pages[0]?.url;
  return (
    <div
      ref={keys.ref}
      className="o-ilist"
      role="list"
      aria-label="Pages with issues"
      onKeyDown={keys.onKeyDown}
    >
      {pages.slice(0, shown).map((page) => (
        <button
          key={page.url}
          type="button"
          role="listitem"
          className="o-irow"
          aria-current={page.url === active ? "true" : undefined}
          title={page.url}
          onClick={() => {
            onSelect(page.url);
            revealDetail();
          }}
        >
          <i className="o-row-lens" aria-hidden />
          <span className="o-irow-t o-irow-path">
            {displayPath(page.url, canonicalHost)}
          </span>
          <SeverityTally counts={page.counts} />
        </button>
      ))}
      {pages.length > shown ? (
        <div className="o-list-more">
          <button
            type="button"
            className="o-btn o-btn-quiet o-sm"
            onClick={() => setShown((count) => count + LIST_STEP)}
          >
            Show {fmtInt(Math.min(LIST_STEP, pages.length - shown))} more of{" "}
            {fmtInt(pages.length - shown)}
          </button>
        </div>
      ) : null}
    </div>
  );
}
