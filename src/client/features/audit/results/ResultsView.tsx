import { useMemo } from "react";
import { fmtInt, Seg } from "@/client/components/optic";
import {
  exportIssues,
  exportPages,
  exportPerformance,
} from "@/client/features/audit/results/export";
import type { AuditResultsData } from "@/client/features/audit/results/types";
import { toIssueGroups } from "@/client/features/audit/results/issueData";
import {
  IssuesView,
  PAGE_PREFIX,
} from "@/client/features/audit/results/IssuesView";
import { GuidelinesTab } from "@/client/features/audit/results/GuidelinesTab";
import { Notices } from "@/client/features/audit/results/Notices";
import { Overview } from "@/client/features/audit/results/Overview";
import { PagesTable } from "@/client/features/audit/results/PagesTable";
import { PerformanceTable } from "@/client/features/audit/results/PerformanceTable";
import { AuditExportMenu } from "@/client/features/audit/display";

/** Declared once and exported: the route mirrors this union for its handler. */
export type ResultsTab = "issues" | "pages" | "performance" | "guidelines";

/**
 * A finished audit: what matters first (issues by severity, pages, speed),
 * anything that limits the report, then the evidence in three views.
 */
export function ResultsView({
  projectId,
  data,
  tab,
  issue,
  onTabChange,
  onIssueChange,
  stoppedEarly,
}: {
  projectId: string;
  data: AuditResultsData;
  tab: string;
  issue: string | undefined;
  onTabChange: (tab: ResultsTab) => void;
  onIssueChange: (issue: string | undefined) => void;
  /** The audit failed part way; the results cover what it crawled. */
  stoppedEarly: boolean;
}) {
  const { audit, lighthouse } = data;
  const auditRef = useMemo(
    () => ({ projectId, auditId: audit.id }),
    [projectId, audit.id],
  );
  const groups = useMemo(
    () => toIssueGroups(data.issueGroups),
    [data.issueGroups],
  );
  const hasPerformance = lighthouse.length > 0;
  const activeTab: ResultsTab =
    tab === "pages" ||
    tab === "guidelines" ||
    (tab === "performance" && hasPerformance)
      ? tab
      : "issues";

  const showPage = (url: string) => {
    onTabChange("issues");
    onIssueChange(PAGE_PREFIX + url);
  };

  return (
    <>
      <Overview data={data} groups={groups} />
      <Notices projectId={projectId} data={data} stoppedEarly={stoppedEarly} />
      <section
        className="o-panel o-results o-thick o-cast o-report"
        aria-label="Audit results"
      >
        <header className="o-res-head">
          <Seg
            label="Results"
            value={activeTab}
            onChange={onTabChange}
            options={[
              {
                value: "issues",
                label: <TabLabel name="Issues" count={data.issueCount} />,
              },
              {
                value: "pages",
                label: <TabLabel name="Pages" count={data.pageCount} />,
              },
              { value: "guidelines", label: "Content guidelines" },
              ...(hasPerformance
                ? [
                    {
                      value: "performance" as const,
                      label: (
                        <TabLabel name="Lighthouse" count={lighthouse.length} />
                      ),
                    },
                  ]
                : []),
            ]}
          />
          <span className="o-grow" />
          {activeTab === "guidelines" ? null : (
            <ResultsExport
              tab={activeTab}
              data={data}
              onExport={(format) => {
                if (activeTab === "performance")
                  exportPerformance(lighthouse, format);
                else if (activeTab === "issues") exportIssues(auditRef, format);
                else exportPages(auditRef, format);
              }}
            />
          )}
        </header>
        {activeTab === "issues" ? (
          <IssuesView
            auditRef={auditRef}
            groups={groups}
            issueCount={data.issueCount}
            pageCount={data.pageCount}
            canonicalHost={data.canonicalHost}
            current={issue}
            onCurrentChange={onIssueChange}
          />
        ) : activeTab === "guidelines" ? (
          <GuidelinesTab projectId={projectId} auditId={audit.id} />
        ) : activeTab === "pages" ? (
          <PagesTable
            auditRef={auditRef}
            canonicalHost={data.canonicalHost}
            totalCount={data.pageCount}
            issueCount={data.issueCount}
            onShowPage={showPage}
          />
        ) : (
          <PerformanceTable
            auditId={audit.id}
            projectId={projectId}
            lighthouse={lighthouse}
            canonicalHost={data.canonicalHost}
          />
        )}
      </section>
    </>
  );
}

function TabLabel({ name, count }: { name: string; count: number }) {
  return (
    <span className="o-tab-l">
      {name}
      <span className="o-tab-n o-tnum">{fmtInt(count)}</span>
    </span>
  );
}

function ResultsExport({
  tab,
  data,
  onExport,
}: {
  tab: Exclude<ResultsTab, "guidelines">;
  data: AuditResultsData;
  onExport: (format: "csv" | "json" | "sheets") => void;
}) {
  const label =
    tab === "issues"
      ? `All ${fmtInt(data.issueCount)} issues`
      : tab === "pages"
        ? `All ${fmtInt(data.pageCount)} pages`
        : `${fmtInt(data.lighthouse.length)} Lighthouse checks`;
  const empty =
    tab === "issues"
      ? data.issueCount === 0
      : tab === "pages"
        ? data.pageCount === 0
        : data.lighthouse.length === 0;
  return (
    <AuditExportMenu
      disabled={empty}
      scopes={[{ id: tab, label, actions: ["sheets", "csv", "json"] }]}
      onExport={(format) => onExport(format)}
    />
  );
}
