import { useMutation, useQuery } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import {
  WarningIcon,
  ArrowLeftIcon,
  ArrowClockwiseIcon,
} from "@phosphor-icons/react";
import { toast } from "sonner";
import {
  exportAuditLighthouseIssues,
  getAuditLighthouseIssues,
} from "@/serverFunctions/lighthouse";
import { downloadFile } from "@/client/lib/download";
import { getErrorCode } from "@/client/lib/error-messages";
import { exportRows } from "@/client/lib/exportRows";
import {
  PageFrame,
  PageHead,
  SectionMessage,
  Spinner,
} from "@/client/components/optic";
import type { CategoryTab, ExportPayload, LighthouseIssue } from "./types";
import { categoryLabel, issuesToTable } from "./utils";
import {
  LighthouseIssueList,
  LighthouseIssuesToolbar,
} from "./LighthouseIssuesParts";
import { LighthouseIssuesSummary } from "./LighthouseIssuesSummary";
import { errorText } from "@/client/features/audit/display";
import { categoryTabs } from "./types";
import { copyText } from "@/client/lib/clipboard";

/** One Lighthouse check of one page: its scores, then what to fix. */
export function LighthouseIssuesScreen({
  projectId,
  resultId,
  category,
  auditId,
}: {
  projectId: string;
  resultId: string;
  category: CategoryTab;
  auditId: string | undefined;
}) {
  const navigate = useNavigate({
    from: "/p/$projectId/audit/issues/$resultId",
  });

  const issuesQuery = useQuery({
    queryKey: ["auditLighthouseIssues", projectId, resultId],
    // A missing result stays missing; don't keep the page waiting on retries.
    retry: (count, error) => getErrorCode(error) !== "NOT_FOUND" && count < 2,
    queryFn: () =>
      getAuditLighthouseIssues({
        data: {
          projectId,
          resultId,
        },
      }),
  });

  const exportMutation = useMutation({
    meta: { errorToast: false },
    mutationFn: (
      data: ExportPayload,
    ): Promise<{ filename: string; content: string }> =>
      exportAuditLighthouseIssues({
        data: {
          projectId,
          resultId,
          ...data,
        },
      }),
  });

  const {
    allIssues,
    categoryCounts,
    runCopy,
    runExport,
    runExportRows,
    selectedCategoryLabel,
    visibleIssues,
  } = useLighthouseIssuesActions({
    category,
    exportMutation,
    allIssues: issuesQuery.data?.issues ?? [],
  });

  const backSearch = auditId ? { auditId, tab: "performance" as const } : {};
  const data = issuesQuery.data;
  const notFound = getErrorCode(issuesQuery.error) === "NOT_FOUND";

  return (
    <div className="o-area-audit">
      <PageFrame
        head={
          <PageHead
            parent={
              <Link
                className="o-crumb-link"
                to="/p/$projectId/audit"
                params={{ projectId }}
                search={backSearch}
              >
                Site Audit
              </Link>
            }
            title="Lighthouse check"
          />
        }
      >
        {issuesQuery.isError ? (
          <section className="o-panel o-thick o-cast">
            <SectionMessage
              icon={WarningIcon}
              tone="bad"
              title={
                notFound
                  ? "This Lighthouse check isn't available"
                  : "Couldn't load this Lighthouse check"
              }
              actions={
                // A missing result stays missing, so retry cannot help.
                notFound ? (
                  <Link
                    className="o-btn o-btn-secondary o-sm"
                    to="/p/$projectId/audit"
                    params={{ projectId }}
                    search={backSearch}
                  >
                    <ArrowLeftIcon aria-hidden />
                    {auditId ? "Back to the audit" : "All audits"}
                  </Link>
                ) : (
                  <button
                    type="button"
                    className="o-btn o-btn-secondary o-sm"
                    disabled={issuesQuery.isFetching}
                    onClick={() => void issuesQuery.refetch()}
                  >
                    {issuesQuery.isFetching ? (
                      <Spinner size="xs" />
                    ) : (
                      <ArrowClockwiseIcon aria-hidden />
                    )}
                    Try again
                  </button>
                )
              }
            >
              {notFound
                ? "Its audit may have been deleted, or the check didn't finish."
                : errorText(
                    issuesQuery.error,
                    "Something went wrong. Try again in a moment.",
                  )}
            </SectionMessage>
          </section>
        ) : (
          <>
            {data ? (
              <LighthouseIssuesSummary
                finalUrl={data.finalUrl}
                strategy={data.strategy}
                scannedAt={data.createdAt}
                scores={data.scores}
                metrics={data.metrics}
              />
            ) : (
              <SummaryGhost />
            )}
            <section
              className="o-panel o-results o-thick o-cast"
              aria-label="Lighthouse issues"
            >
              <LighthouseIssuesToolbar
                category={category}
                categoryCounts={categoryCounts}
                selectedCategoryLabel={selectedCategoryLabel}
                isBusy={exportMutation.isPending}
                loading={issuesQuery.isPending}
                visibleIssues={visibleIssues}
                allIssues={allIssues}
                onCategoryChange={(next) =>
                  void navigate({
                    search: (prev) => ({ ...prev, category: next }),
                    replace: true,
                  })
                }
                onCopy={(payload, message) => {
                  void runCopy(payload, message);
                }}
                onExport={(payload) => {
                  void runExport(payload);
                }}
                onExportRows={runExportRows}
              />
              <LighthouseIssueList
                issues={visibleIssues}
                isLoading={issuesQuery.isPending}
                category={category}
                noDetails={data != null && !data.hasIssueDetails}
              />
            </section>
          </>
        )}
      </PageFrame>
    </div>
  );
}

// The loaded summary's shape: meta line, path and Open page, four rings with
// captions, eight metrics. Anything shorter pushes the issue list down when the
// check loads.
function SummaryGhost() {
  return (
    <section
      className="o-panel o-thick o-cast o-lh-sum"
      aria-busy
      aria-label="Loading the Lighthouse check"
    >
      <div className="o-lh-head">
        <div className="o-lh-ghost-meta">
          <span className="o-ghost" style={{ width: 150 }} />
        </div>
        <div className="o-lh-ghost-title">
          <span className="o-ghost" style={{ width: "45%", height: 14 }} />
        </div>
        <span className="o-ghost o-lh-ghost-open" />
      </div>
      <div className="o-lh-body">
        <div className="o-rings">
          {[0, 1, 2, 3].map((index) => (
            <div key={index} className="o-ring">
              <span className="o-ring-ghost o-ghost" />
              <span className="o-lh-ghost-dt">
                <span className="o-ghost" style={{ width: 48 }} />
              </span>
            </div>
          ))}
        </div>
        <div className="o-lh-metrics" aria-hidden>
          {Array.from({ length: 8 }, (_, index) => (
            <div key={index}>
              <span className="o-lh-ghost-dt">
                <span className="o-ghost" style={{ width: 28 }} />
              </span>
              <span className="o-lh-ghost-dd">
                <span className="o-ghost" style={{ width: 56, height: 12 }} />
              </span>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

function useLighthouseIssuesActions({
  allIssues,
  category,
  exportMutation,
}: {
  allIssues: LighthouseIssue[];
  category: CategoryTab;
  exportMutation: {
    mutateAsync: (
      data: ExportPayload,
    ) => Promise<{ filename: string; content: string }>;
  };
}) {
  const visibleIssues =
    category === "all"
      ? allIssues
      : allIssues.filter((issue) => issue.category === category);
  const selectedCategoryLabel = categoryLabel(category);
  const categoryCounts = getCategoryCounts(allIssues);

  const runExport = async (data: ExportPayload) => {
    try {
      const exported = await exportMutation.mutateAsync(data);
      downloadFile(exported.content, exported.filename, "application/json");
      toast.success("Download started");
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Failed to export payload";
      toast.error(message);
    }
  };

  const runExportRows = (
    format: "csv" | "sheets",
    rows: LighthouseIssue[],
    variant: "all" | "current",
  ) => {
    void exportRows({
      format,
      feature: `lighthouse_issues_${variant}`,
      ...issuesToTable(rows),
      filename: `lighthouse-${variant}-${category}-issues`,
    });
  };

  const runCopy = async (data: ExportPayload, toastMessage: string) => {
    try {
      const exported = await exportMutation.mutateAsync(data);
      await copyText(exported.content);
      toast.success(toastMessage);
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Failed to copy payload";
      toast.error(message);
    }
  };

  return {
    allIssues,
    categoryCounts,
    runCopy,
    runExport,
    runExportRows,
    selectedCategoryLabel,
    visibleIssues,
  };
}

function getCategoryCounts(
  allIssues: LighthouseIssue[],
): Record<CategoryTab, number> {
  return categoryTabs.reduce<Record<CategoryTab, number>>(
    (acc, tab) => {
      if (tab === "all") {
        acc[tab] = allIssues.length;
        return acc;
      }
      acc[tab] = allIssues.filter((issue) => issue.category === tab).length;
      return acc;
    },
    {
      all: allIssues.length,
      performance: 0,
      accessibility: 0,
      "best-practices": 0,
      seo: 0,
    },
  );
}
