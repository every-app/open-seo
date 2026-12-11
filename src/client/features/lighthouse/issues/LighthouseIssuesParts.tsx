import { CheckCircleIcon, FileDashedIcon } from "@phosphor-icons/react";
import { fmtInt, Seg, SectionMessage } from "@/client/components/optic";
import {
  AuditExportMenu,
  SeverityTally,
} from "@/client/features/audit/display";
import type { CategoryTab, ExportPayload, LighthouseIssue } from "./types";
import { LighthouseIssueRow } from "./LighthouseIssueRow";
import { categoryLabel } from "./utils";
import { categoryTabs } from "./types";

type ExportAction = "sheets" | "csv" | "copy-json" | "json";

/** Category tabs and the export menu, in the issues panel head. */
export function LighthouseIssuesToolbar({
  category,
  categoryCounts,
  selectedCategoryLabel,
  isBusy,
  loading,
  visibleIssues,
  allIssues,
  onCategoryChange,
  onCopy,
  onExport,
  onExportRows,
}: {
  category: CategoryTab;
  categoryCounts: Record<CategoryTab, number>;
  selectedCategoryLabel: string;
  isBusy: boolean;
  /** Counts aren't known yet. */
  loading: boolean;
  visibleIssues: LighthouseIssue[];
  allIssues: LighthouseIssue[];
  onCategoryChange: (next: CategoryTab) => void;
  onCopy: (data: ExportPayload, toastMessage: string) => void;
  onExport: (data: ExportPayload) => void;
  onExportRows: (
    format: "csv" | "sheets",
    issues: LighthouseIssue[],
    variant: "all" | "current",
  ) => void;
}) {
  const exportCurrentCategory: ExportPayload =
    category === "all" ? { mode: "issues" } : { mode: "category", category };
  const categoryLabelLower = selectedCategoryLabel.toLowerCase();

  // One menu section per scope. The saved payload has no issue rows, so it
  // offers only the JSON formats.
  const scopes: Array<{
    id: string;
    label: string;
    actions: ExportAction[];
    issues: LighthouseIssue[];
    payload: ExportPayload;
    copied: string;
  }> = [
    ...(category === "all"
      ? []
      : [
          {
            id: "current",
            label: `${selectedCategoryLabel} issues`,
            actions: ["sheets", "csv", "copy-json", "json"] as ExportAction[],
            issues: visibleIssues,
            payload: exportCurrentCategory,
            copied: `Copied ${categoryLabelLower} issues`,
          },
        ]),
    {
      id: "all",
      label: "All actionable issues",
      actions: ["sheets", "csv", "copy-json", "json"],
      issues: allIssues,
      payload: { mode: "issues" },
      copied: "Copied all actionable issues",
    },
    {
      id: "full",
      label: "Saved Lighthouse payload",
      actions: ["copy-json", "json"],
      issues: [],
      payload: { mode: "full" },
      copied: "Copied saved Lighthouse payload",
    },
  ];

  return (
    <header className="o-res-head">
      <Seg
        label="Category"
        value={category}
        onChange={onCategoryChange}
        options={categoryTabs.map((tab) => ({
          value: tab,
          label: (
            <span className="o-tab-l">
              {categoryLabel(tab)}
              {loading ? null : (
                <span className="o-tab-n o-tnum">
                  {fmtInt(categoryCounts[tab])}
                </span>
              )}
            </span>
          ),
        }))}
      />
      <span className="o-grow" />
      {visibleIssues.length > 0 ? (
        <SeverityTally
          counts={{
            critical: visibleIssues.filter((i) => i.severity === "critical")
              .length,
            warning: visibleIssues.filter((i) => i.severity === "warning")
              .length,
            info: visibleIssues.filter((i) => i.severity === "info").length,
          }}
        />
      ) : null}
      <AuditExportMenu
        busy={isBusy}
        disabled={loading}
        scopes={scopes}
        onExport={(action, scopeId) => {
          const scope = scopes.find((item) => item.id === scopeId);
          if (!scope) return;
          if (action === "copy-json") onCopy(scope.payload, scope.copied);
          else if (action === "json") onExport(scope.payload);
          else
            onExportRows(
              action,
              scope.issues,
              scopeId === "all" ? "all" : "current",
            );
        }}
      />
    </header>
  );
}

export function LighthouseIssueList({
  issues,
  isLoading,
  category,
  noDetails,
}: {
  issues: LighthouseIssue[];
  isLoading: boolean;
  category: CategoryTab;
  /** The run was stored before issue details were kept. */
  noDetails: boolean;
}) {
  if (isLoading) {
    return (
      <ul className="o-lh-list" aria-busy aria-label="Loading issues">
        {[52, 38, 60, 44, 30].map((width, index) => (
          <li key={index} className="o-lh-item" aria-hidden>
            <div className="o-lh-row o-lh-ghost">
              <span className="o-ghost" style={{ width: 64 }} />
              <span className="o-ghost" style={{ width: `${width}%` }} />
            </div>
          </li>
        ))}
      </ul>
    );
  }
  if (noDetails) {
    return (
      <SectionMessage
        icon={FileDashedIcon}
        title="No issue details saved"
        divider
      >
        Run the audit again to see them.
      </SectionMessage>
    );
  }
  if (!issues.length) {
    return (
      <SectionMessage
        icon={CheckCircleIcon}
        title="Nothing to fix here"
        divider
      />
    );
  }
  return (
    <ul className="o-lh-list" aria-label="Lighthouse issues">
      {issues.map((issue, issueIndex) => (
        <LighthouseIssueRow
          key={`${issue.category}-${issue.auditKey}-${issueIndex}`}
          issue={issue}
          showCategory={category === "all"}
        />
      ))}
    </ul>
  );
}
