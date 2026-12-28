import { useReadOnly } from "@/client/features/team/readOnly";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  WarningIcon,
  ArrowSquareOutIcon,
  FileArrowDownIcon,
  FileXIcon,
  GlobeIcon,
  LayoutIcon,
  LockIcon,
  ArrowsOutIcon,
  DotsThreeIcon,
  TrashIcon,
} from "@phosphor-icons/react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/client/components/ui/dropdown-menu";
import {
  PageHead,
  Panel,
  SectionMessage,
  usePageShortcuts,
} from "@/client/components/optic";
import {
  getErrorCode,
  getStandardErrorMessage,
} from "@/client/lib/error-messages";
import { captureClientEvent } from "@/client/lib/posthog";
import { formatRelativeTime } from "@/client/lib/relative-time";
import { usesBetterAuthClient } from "@/lib/auth-mode";
import { getReport, type ReportListItem } from "@/serverFunctions/reports";
import { DeleteReportDialog, ShareReportDialog } from "./dialogs";
import { fullDate, reportKind } from "./format";
import { OutdatedSkillsNote } from "./OutdatedSkillsNote";
import { ReportsCrumb, RetryButton } from "./parts";
import {
  FullScreenReport,
  ReportViewer,
  SheetPlaceholder,
} from "./ReportViewer";
import {
  formatCreatedBy,
  reportQueryKey,
  reportsQueryKey,
  useDeleteReport,
} from "./shared";

/**
 * The reading view. The document is the page: a quiet head (where you are and
 * what you can do with it), then the report on a white sheet that fills the
 * rest of the screen. Viewer controls sit in the sheet's own bar, never over
 * the document.
 */
export function ReportDetailPage({
  projectId,
  reportId,
  full,
  onFullChange,
}: {
  projectId: string;
  reportId: string;
  full: boolean;
  onFullChange: (full: boolean) => void;
}) {
  // Share links need Better Auth accounts (see shareAccess.ts), so an Access
  // or no-auth self-hosted deployment keeps Export as its primary action
  // rather than a button the server refuses.
  const readOnly = useReadOnly();
  const canShare = !readOnly && usesBetterAuthClient();
  const navigate = useNavigate();
  const [showDelete, setShowDelete] = useState(false);
  const [showShare, setShowShare] = useState(false);
  const openedRef = useRef<string | null>(null);
  const queryClient = useQueryClient();
  const reportQuery = useQuery({
    queryKey: reportQueryKey(projectId, reportId),
    queryFn: () => getReport({ data: { projectId, reportId } }),
    // A report opened from this project's list can start loading its sheet
    // while the metadata refreshes. The sandboxed /r route authorizes every
    // document request independently. Never cache the document here.
    placeholderData: () => {
      const pages = queryClient.getQueriesData<{ reports: ReportListItem[] }>({
        queryKey: reportsQueryKey(projectId),
      });
      for (const [, page] of pages) {
        const report = page?.reports.find((item) => item.id === reportId);
        if (report) return report;
      }
    },
    // The report may have been replaced by an agent seconds ago; the app-wide
    // 5-minute staleTime would show the previous metadata as current.
    staleTime: 0,
    // A deleted report is a NOT_FOUND, not a flake; retrying it only delays
    // the not-found answer by several seconds.
    retry: false,
  });
  const deleteMutation = useDeleteReport(projectId, () => {
    setShowDelete(false);
    // `replace`, so Back does not return to the deleted report's URL.
    void navigate({
      to: "/p/$projectId/reports",
      params: { projectId },
      replace: true,
    });
  });

  // One open event per report, once its metadata (and so its skill) is known.
  const loadedReport = reportQuery.isPlaceholderData
    ? undefined
    : reportQuery.data;
  useEffect(() => {
    if (!loadedReport || openedRef.current === loadedReport.id) return;
    openedRef.current = loadedReport.id;
    captureClientEvent("report:opened", {
      project_id: projectId,
      report_id: loadedReport.id,
      skill: loadedReport.skill,
    });
  }, [projectId, loadedReport]);

  // Stable, so the full-screen Esc listener is not re-registered (and Exit
  // re-focused) on every render.
  const exitFullScreen = useCallback(() => onFullChange(false), [onFullChange]);

  usePageShortcuts({
    f: () => {
      if (reportQuery.data) onFullChange(true);
    },
  });

  if (reportQuery.isPending) {
    return (
      <Frame projectId={projectId} title={null}>
        <Panel as="div" className="o-rd-doc">
          <div className="o-rd-bar" aria-hidden>
            <span className="o-ghost" style={{ width: 120 }} />
            <span className="o-ghost" style={{ width: 96 }} />
            <span className="o-ghost" style={{ width: 110 }} />
          </div>
          <div className="o-rp-sheet">
            <SheetPlaceholder />
          </div>
        </Panel>
      </Frame>
    );
  }

  // A failed refetch keeps the loaded report on screen, unless the report is
  // gone: then the not-found answer replaces it.
  const notFound =
    reportQuery.isError && getErrorCode(reportQuery.error) === "NOT_FOUND";
  if (notFound || reportQuery.data === undefined) {
    return (
      <Frame
        projectId={projectId}
        title={notFound ? "Report not found" : "Report"}
      >
        <Panel>
          {/* A deleted report and another project's report are the same
              answer on purpose, so ids cannot be probed. Retrying either
              cannot help. */}
          {notFound ? (
            <SectionMessage
              icon={FileXIcon}
              title="This report isn't here"
              actions={
                <Link
                  className="o-btn o-btn-secondary o-sm"
                  to="/p/$projectId/reports"
                  params={{ projectId }}
                >
                  Back to reports
                </Link>
              }
            >
              It was deleted, or it belongs to a project you can't open.
            </SectionMessage>
          ) : (
            <SectionMessage
              icon={WarningIcon}
              tone="bad"
              title="Couldn't load the report"
              actions={
                <RetryButton
                  pending={reportQuery.isFetching}
                  onClick={() => void reportQuery.refetch()}
                />
              }
            >
              {getStandardErrorMessage(
                reportQuery.error,
                "Something went wrong.",
              )}
            </SectionMessage>
          )}
        </Panel>
      </Frame>
    );
  }

  const report = reportQuery.data;

  if (full) {
    return (
      <FullScreenReport
        reportId={report.id}
        title={report.title}
        onExit={exitFullScreen}
      />
    );
  }

  // `?print=1` serves the same document with a print() script appended, so
  // the new tab opens the print dialog itself.
  const exportPdf = () => {
    captureClientEvent("report:exported_pdf", {
      project_id: projectId,
      report_id: report.id,
    });
    window.open(`/r/${report.id}?print=1`, "_blank", "noopener");
  };

  return (
    <Frame
      projectId={projectId}
      title={report.title}
      actions={
        <>
          {canShare ? (
            <button
              type="button"
              className="o-btn o-btn-primary"
              onClick={() => setShowShare(true)}
            >
              {/* The icon carries the state: a globe once a public link is
                  live, a lock while only members can open it. */}
              {report.shareToken ? (
                <GlobeIcon aria-hidden />
              ) : (
                <LockIcon aria-hidden />
              )}
              Share
            </button>
          ) : null}
          <button
            type="button"
            className={
              canShare ? "o-btn o-btn-secondary" : "o-btn o-btn-primary"
            }
            onClick={exportPdf}
          >
            <FileArrowDownIcon aria-hidden />
            <span className="o-rd-label">Export PDF</span>
          </button>
          {!readOnly && (
            <DropdownMenu>
              <DropdownMenuTrigger
                className="o-btn o-btn-quiet o-icon-btn"
                aria-label="Report actions"
              >
                <DotsThreeIcon aria-hidden />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-44">
                <DropdownMenuItem
                  variant="destructive"
                  onClick={() => setShowDelete(true)}
                >
                  <TrashIcon />
                  Delete report
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </>
      }
    >
      <Panel as="div" className="o-rd-doc">
        <div className="o-rd-bar">
          <ReportMeta
            report={report}
            onShare={canShare ? () => setShowShare(true) : undefined}
          />
          <span className="o-grow" />
          <button
            type="button"
            className="o-btn o-btn-quiet o-sm o-icon-btn"
            aria-label="Full screen"
            title="Full screen (F)"
            onClick={() => onFullChange(true)}
          >
            <ArrowsOutIcon aria-hidden />
          </button>
          <a
            className="o-btn o-btn-quiet o-sm o-icon-btn"
            href={`/r/${report.id}`}
            target="_blank"
            rel="noreferrer"
            aria-label="Open in a new tab"
            title="Open in a new tab"
          >
            <ArrowSquareOutIcon aria-hidden />
          </a>
        </div>
        {reportQuery.isError ? (
          <div className="o-error-strip" role="alert">
            <WarningIcon aria-hidden />
            <span>
              Couldn't refresh this report.{" "}
              {getStandardErrorMessage(
                reportQuery.error,
                "Something went wrong.",
              )}
            </span>
            <RetryButton
              pending={reportQuery.isFetching}
              onClick={() => void reportQuery.refetch()}
            />
          </div>
        ) : null}
        {!readOnly && report.skillsOutdated ? <OutdatedSkillsNote /> : null}
        <ReportViewer src={`/r/${report.id}`} title={report.title} />
      </Panel>

      {canShare && showShare ? (
        <ShareReportDialog
          report={report}
          onClose={() => setShowShare(false)}
        />
      ) : null}
      {!readOnly && showDelete ? (
        <DeleteReportDialog
          title={report.title}
          pending={deleteMutation.isPending}
          onClose={() => setShowDelete(false)}
          onConfirm={() => deleteMutation.mutate(report.id)}
        />
      ) : null}
    </Frame>
  );
}

/** The page around the sheet: the breadcrumb head, then the content. */
function Frame({
  projectId,
  title,
  actions,
  children,
}: {
  projectId: string;
  /** Null while the report loads. */
  title: string | null;
  actions?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="o-area-reports">
      <div className="o-page">
        <div className="o-rd">
          <PageHead
            parent={<ReportsCrumb projectId={projectId} />}
            title={
              title ?? (
                <span className="o-ghost" style={{ width: 220, height: 12 }} />
              )
            }
            actions={
              actions ? <div className="o-rd-actions">{actions}</div> : null
            }
          />
          {children}
        </div>
      </div>
    </div>
  );
}

function ReportMeta({
  report,
  onShare,
}: {
  report: ReportListItem;
  onShare?: () => void;
}) {
  const kind = reportKind(report);
  return (
    <dl className="o-rd-meta">
      <div>
        <dt className="o-sr">Type</dt>
        <dd className="o-rp-kind">
          {kind?.template ? <LayoutIcon aria-hidden /> : null}
          {kind?.label ?? "No type"}
        </dd>
      </div>
      <div>
        <dt>By</dt>
        <dd>{formatCreatedBy(report)}</dd>
      </div>
      <div>
        <dt className="o-sr">Updated</dt>
        <dd>
          <time dateTime={report.updatedAt} title={fullDate(report.updatedAt)}>
            Updated {formatRelativeTime(report.updatedAt)}
          </time>
        </dd>
      </div>
      {report.shareToken ? (
        <div>
          <dt className="o-sr">Sharing</dt>
          <dd>
            {onShare ? (
              <button type="button" className="o-rp-public" onClick={onShare}>
                <GlobeIcon aria-hidden />
                Public link
              </button>
            ) : (
              <span className="o-rp-public">
                <GlobeIcon aria-hidden />
                Public link
              </span>
            )}
          </dd>
        </div>
      ) : null}
    </dl>
  );
}
