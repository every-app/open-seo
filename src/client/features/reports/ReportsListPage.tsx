import { useReadOnly } from "@/client/features/team/readOnly";
import { ReportBrandingButton } from "./ReportBrandingButton";
import { useState } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import {
  WarningIcon,
  ArrowSquareOutIcon,
  LayoutIcon,
  MagnifyingGlassMinusIcon,
  TrashIcon,
} from "@phosphor-icons/react";
import {
  Btn,
  DataGrid,
  fmtInt,
  PageFrame,
  PageHead,
  Pager,
  Panel,
  PanelHead,
  SectionMessage,
  type GridColumn,
} from "@/client/components/optic";
import { useDebouncedDraft } from "@/client/hooks/useDebouncedDraft";
import { getStandardErrorMessage } from "@/client/lib/error-messages";
import { formatRelativeTime } from "@/client/lib/relative-time";
import { listReports, type ReportListItem } from "@/serverFunctions/reports";
import {
  REPORT_DEFAULT_LIST_LIMIT as PAGE_SIZE,
  type ReportHistoryQuery,
} from "@/types/schemas/reports";
import { DeleteReportDialog } from "./dialogs";
import { fullDate, reportKind } from "./format";
import { ReportGenerator, type ActiveReport } from "./ReportGenerator";
import { RetryButton, ReportTitle, SearchField } from "./parts";
import { formatCreatedBy, reportsQueryKey, useDeleteReport } from "./shared";

const SEARCH_FROM = 8;

function useReportHistory(projectId: string) {
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState<{
    field: ReportHistoryQuery["sort"];
    dir: ReportHistoryQuery["dir"];
  }>({ field: "updated", dir: "desc" });
  const [draft, setDraft] = useDebouncedDraft(
    search,
    (value) => {
      setSearch(value);
      setPage(1);
    },
    (value) => value.trim(),
    200,
  );
  const params = {
    search,
    sort: sort.field,
    dir: sort.dir,
    limit: PAGE_SIZE,
    offset: (page - 1) * PAGE_SIZE,
  };
  const query = useQuery({
    queryKey: [...reportsQueryKey(projectId), params],
    // Keep the range and sort indicator with the rows while the next page loads.
    queryFn: async () => ({
      ...(await listReports({ data: { projectId, ...params } })),
      page,
      search,
      sort,
    }),
    placeholderData: keepPreviousData,
    staleTime: 0,
  });
  const pageCount = Math.max(
    1,
    Math.ceil((query.data?.matchCount ?? 0) / PAGE_SIZE),
  );
  // A deletion can remove the last page, even in another tab.
  if (query.data && !query.isPlaceholderData && page > pageCount) {
    setPage(pageCount);
  }

  function onSort(field: string) {
    if (field !== "title" && field !== "kind" && field !== "updated") return;
    setPage(1);
    const descending =
      field === sort.field ? sort.dir === "asc" : field === "updated";
    setSort({ field, dir: descending ? "desc" : "asc" });
  }

  return {
    query,
    search: query.data?.search ?? search,
    draft,
    setDraft,
    sort: query.data?.sort ?? sort,
    onSort,
    page: query.data?.page ?? page,
    setPage,
    pageCount,
  };
}

export function ReportsListPage({ projectId }: { projectId: string }) {
  const readOnly = useReadOnly();
  const [pendingDelete, setPendingDelete] = useState<ReportListItem | null>(
    null,
  );
  const list = useReportHistory(projectId);
  const deleteMutation = useDeleteReport(projectId, () =>
    setPendingDelete(null),
  );
  const { query } = list;

  function history(active: ActiveReport[] = []) {
    if (!query.data && query.isError && !active.length) {
      return (
        <Panel>
          <SectionMessage
            icon={WarningIcon}
            tone="bad"
            title="Couldn't load your reports"
            actions={
              <RetryButton
                pending={query.isFetching}
                onClick={() => void query.refetch()}
              />
            }
          >
            {getStandardErrorMessage(query.error, "Something went wrong.")}
          </SectionMessage>
        </Panel>
      );
    } else if (!active.length && query.data?.totalCount === 0) {
      return (
        readOnly && (
          <Panel>
            <SectionMessage title="No reports yet" />
          </Panel>
        )
      );
    } else {
      return (
        <ReportsPanel
          projectId={projectId}
          list={list}
          active={active}
          onDelete={readOnly ? undefined : setPendingDelete}
        />
      );
    }
  }

  return (
    <div className="o-area-reports">
      <PageFrame
        head={
          <PageHead
            title="Reports"
            description="Structured SEO findings and recommendations for your site."
            actions={
              !readOnly && (
                <div className="o-rd-actions">
                  <ReportBrandingButton projectId={projectId} />
                  <Link
                    className="o-btn o-btn-secondary"
                    to="/p/$projectId/reports/templates"
                    params={{ projectId }}
                  >
                    <LayoutIcon aria-hidden />
                    Templates
                  </Link>
                </div>
              )
            }
          />
        }
      >
        {readOnly ? (
          history()
        ) : (
          <ReportGenerator
            projectId={projectId}
            showExample={query.data?.hasSeoAudit === false}
          >
            {history}
          </ReportGenerator>
        )}
      </PageFrame>
      {!readOnly && pendingDelete ? (
        <DeleteReportDialog
          title={pendingDelete.title}
          pending={deleteMutation.isPending}
          onClose={() => setPendingDelete(null)}
          onConfirm={() => deleteMutation.mutate(pendingDelete.id)}
        />
      ) : null}
    </div>
  );
}

function ReportsPanel({
  projectId,
  list,
  active,
  onDelete,
}: {
  projectId: string;
  list: ReturnType<typeof useReportHistory>;
  active: ActiveReport[];
  onDelete?: (report: ReportListItem) => void;
}) {
  const navigate = useNavigate();
  const { query, page, pageCount, search, draft, setDraft } = list;
  const { reports = [], totalCount = 0, matchCount = 0 } = query.data ?? {};
  const loading = query.isPending && !active.length;
  const rows = [...active, ...reports];
  const first = (page - 1) * PAGE_SIZE + 1;
  const open = (report: ReportListItem | ActiveReport) => {
    if ("stop" in report) return;
    void navigate({
      to: "/p/$projectId/reports/$reportId",
      params: { projectId, reportId: report.id },
    });
  };

  const columns: GridColumn<ReportListItem | ActiveReport>[] = [
    {
      id: "title",
      header: "Title",
      // Narrow enough that Title, Updated and the actions fit a phone.
      width: "minmax(120px, 1fr)",
      sortable: true,
      cell: (report) => <ReportTitle report={report} projectId={projectId} />,
    },
    {
      id: "kind",
      header: "Type",
      width: "minmax(140px, 176px)",
      sortable: true,
      hideBelow: 560,
      cell: (report) => {
        if ("stop" in report) return null;
        const kind = reportKind(report);
        if (!kind) return <span className="o-rp-nil">—</span>;
        return (
          <span
            className="o-rp-kind"
            title={kind.template ? "Written from a template" : undefined}
          >
            {kind.template ? <LayoutIcon aria-hidden /> : null}
            {kind.label}
          </span>
        );
      },
    },
    {
      id: "by",
      header: "Created by",
      width: "minmax(130px, 176px)",
      hideBelow: 820,
      cell: (report) => (
        <span className="o-rp-by">
          {"stop" in report ? "You" : formatCreatedBy(report)}
        </span>
      ),
    },
    {
      id: "updated",
      header: "Updated",
      width: "112px",
      align: "end",
      sortable: true,
      cell: (report) => (
        <time
          className="o-rp-when"
          dateTime={report.updatedAt}
          title={fullDate(report.updatedAt)}
        >
          {formatRelativeTime(report.updatedAt)}
        </time>
      ),
    },
  ];

  return (
    <Panel className="o-results" labelledBy="reports-title">
      <PanelHead
        id="reports-title"
        title="Report history"
        count={
          loading
            ? undefined
            : search
              ? `${fmtInt(matchCount)} of ${fmtInt(totalCount)}`
              : fmtInt(totalCount + active.length)
        }
      >
        {loading || totalCount > SEARCH_FROM || draft || search ? (
          <SearchField value={draft} onChange={setDraft} />
        ) : null}
      </PanelHead>
      {loading ? (
        <p className="o-sr" role="status">
          Loading reports
        </p>
      ) : null}
      {query.isError ? (
        <div className="o-error-strip" role="alert">
          <WarningIcon aria-hidden />
          <span>
            Couldn't refresh the list.{" "}
            {getStandardErrorMessage(query.error, "Something went wrong.")}
          </span>
          <RetryButton
            pending={query.isFetching}
            onClick={() => void query.refetch()}
          />
        </div>
      ) : null}
      {loading || rows.length > 0 ? (
        <DataGrid
          loading={loading ? 5 : false}
          label="Reports"
          columns={columns}
          rows={rows}
          getRowId={(report) => report.id}
          sort={list.sort}
          onSort={list.onSort}
          onRowOpen={open}
          rowActions={(report) =>
            "stop" in report ? (
              <Btn
                className="o-rp-stop"
                size="sm"
                pending={report.stopping}
                onClick={report.stop}
              >
                Stop
              </Btn>
            ) : (
              <>
                <a
                  className="o-btn o-btn-quiet o-sm o-icon-btn"
                  href={`/r/${report.id}`}
                  target="_blank"
                  rel="noreferrer"
                  aria-label={`Open ${report.title} in a new tab`}
                  title="Open in a new tab"
                >
                  <ArrowSquareOutIcon aria-hidden />
                </a>
                {onDelete && (
                  <button
                    type="button"
                    className="o-btn o-btn-quiet o-sm o-icon-btn"
                    aria-label={`Delete ${report.title}`}
                    title="Delete"
                    onClick={() => onDelete(report)}
                  >
                    <TrashIcon aria-hidden />
                  </button>
                )}
              </>
            )
          }
        />
      ) : null}
      {search && query.data?.matchCount === 0 && !query.isPlaceholderData ? (
        <SectionMessage
          icon={MagnifyingGlassMinusIcon}
          title={`No reports match “${search}”`}
          divider
          actions={
            <Btn variant="secondary" size="sm" onClick={() => setDraft("")}>
              Clear search
            </Btn>
          }
        />
      ) : null}
      {pageCount > 1 ? (
        <footer className="o-res-foot">
          <span>
            {fmtInt(first)}
            {reports.length > 1
              ? `–${fmtInt(first + reports.length - 1)}`
              : ""}{" "}
            of {fmtInt(matchCount)} saved reports
          </span>
          <Pager
            page={page}
            pageCount={pageCount}
            onPage={(next) => {
              list.setPage(next);
              document
                .getElementById("reports-title")
                ?.closest(".o-panel")
                ?.scrollIntoView({ block: "start" });
            }}
          />
        </footer>
      ) : null}
    </Panel>
  );
}
