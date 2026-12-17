import { useMemo, useState } from "react";
import { sort as sortBy } from "remeda";
import { useNavigate } from "@tanstack/react-router";
import {
  CaretRightIcon,
  MonitorIcon,
  MagnifyingGlassIcon,
  MagnifyingGlassMinusIcon,
  DeviceMobileIcon,
  XIcon,
} from "@phosphor-icons/react";
import {
  DataGrid,
  fmtInt,
  SectionMessage,
  type GridColumn,
  type GridSort,
} from "@/client/components/optic";
import {
  EMPTY_PERFORMANCE_FILTERS,
  filterPerformanceRows,
  isLighthouseFailure,
  type PerformanceFilters,
  type PerformanceRowData,
} from "@/client/features/audit/results/AuditResultsTableFilterLogic";
import type { AuditLighthouseRow } from "@/client/features/audit/results/types";
import { displayPath } from "@/client/features/audit/results/issueData";
import { fmtMs, Score } from "@/client/features/audit/display";
import { FilterChips } from "@/client/features/audit/results/filterParts";
import {
  chipsFor,
  PerformanceFilterSheet,
} from "@/client/features/audit/results/performanceFilters";
import { extractPathname } from "@/client/features/audit/shared";

type SortValue = (row: PerformanceRowData) => string | number | null;

const SORT_VALUE: Record<string, SortValue> = {
  pagePath: (row) => row.pagePath,
  strategy: (row) => row.strategy,
  performanceScore: (row) => row.performanceScore,
  accessibilityScore: (row) => row.accessibilityScore,
  seoScore: (row) => row.seoScore,
  lcpMs: (row) => row.lcpMs,
  cls: (row) => row.cls,
  inpMs: (row) => row.inpMs,
  ttfbMs: (row) => row.ttfbMs,
};

/** Nulls (failed checks) sort last either way. */
function compare(
  a: PerformanceRowData,
  b: PerformanceRowData,
  sort: GridSort,
): number {
  const value = SORT_VALUE[sort.field] ?? SORT_VALUE.performanceScore;
  const left = value(a);
  const right = value(b);
  if (left == null && right == null) return 0;
  if (left == null) return 1;
  if (right == null) return -1;
  const order =
    typeof left === "number" && typeof right === "number"
      ? left - right
      : String(left).localeCompare(String(right));
  return sort.dir === "asc" ? order : -order;
}

/** Lighthouse checks: one row per page and device, worst first. */
export function PerformanceTable({
  auditId,
  projectId,
  lighthouse,
  canonicalHost,
}: {
  auditId: string;
  projectId: string;
  lighthouse: AuditLighthouseRow[];
  canonicalHost: string;
}) {
  const navigate = useNavigate();
  const [filters, setFilters] = useState(EMPTY_PERFORMANCE_FILTERS);
  const [sort, setSort] = useState<GridSort>({
    field: "performanceScore",
    dir: "asc",
  });
  const rows = useMemo(
    () =>
      lighthouse.map((result) => ({
        ...result,
        pagePath: result.pageUrl ? extractPathname(result.pageUrl) : null,
      })),
    [lighthouse],
  );
  const visible = useMemo(
    () =>
      sortBy(filterPerformanceRows(rows, filters), (a, b) =>
        compare(a, b, sort),
      ),
    [rows, filters, sort],
  );
  const set = (patch: Partial<PerformanceFilters>) =>
    setFilters((current) => ({ ...current, ...patch }));
  const chips = chipsFor(filters, set);
  const filtered = chips.length > 0 || filters.query.trim() !== "";
  // oxlint-disable-next-line unicorn/consistent-function-scoping -- existing nested helper
  const canOpen = (row: PerformanceRowData) =>
    Boolean(row.r2Key) && !isLighthouseFailure(row);

  const columns: GridColumn<PerformanceRowData>[] = [
    {
      id: "pagePath",
      header: "Page",
      width: "minmax(160px, 1fr)",
      sortable: true,
      cell: (row) => (
        <span className="o-path" title={row.pageUrl ?? undefined}>
          {row.pageUrl ? displayPath(row.pageUrl, canonicalHost) : "–"}
        </span>
      ),
    },
    {
      id: "strategy",
      header: "Device",
      width: "104px",
      sortable: true,
      cell: (row) => (
        <span className="o-device">
          {row.strategy === "mobile" ? (
            <DeviceMobileIcon aria-hidden />
          ) : (
            <MonitorIcon aria-hidden />
          )}
          {row.strategy === "mobile" ? "Mobile" : "Desktop"}
        </span>
      ),
    },
    {
      id: "performanceScore",
      header: "Performance",
      width: "112px",
      align: "end",
      sortable: true,
      cell: (row) =>
        isLighthouseFailure(row) ? (
          <span
            className="o-code"
            data-tone="bad"
            title={row.errorMessage ?? "Lighthouse returned no category scores"}
          >
            Failed
          </span>
        ) : (
          <Score score={row.performanceScore} />
        ),
    },
    {
      id: "accessibilityScore",
      header: "Accessibility",
      width: "112px",
      align: "end",
      sortable: true,
      hideBelow: 760,
      cell: (row) => <Score score={row.accessibilityScore} />,
    },
    {
      id: "seoScore",
      header: "SEO",
      width: "72px",
      align: "end",
      sortable: true,
      hideBelow: 600,
      cell: (row) => <Score score={row.seoScore} />,
    },
    {
      id: "lcpMs",
      header: "LCP",
      help: "Largest Contentful Paint: when the main content shows",
      width: "80px",
      align: "end",
      sortable: true,
      hideBelow: 880,
      cell: (row) =>
        row.lcpMs ? (
          `${(row.lcpMs / 1000).toFixed(1)} s`
        ) : (
          <span className="o-nil">–</span>
        ),
    },
    {
      id: "cls",
      header: "CLS",
      help: "Cumulative Layout Shift: how much the page jumps while loading",
      width: "72px",
      align: "end",
      sortable: true,
      hideBelow: 960,
      cell: (row) =>
        row.cls != null ? row.cls.toFixed(3) : <span className="o-nil">–</span>,
    },
    {
      id: "inpMs",
      header: "INP",
      help: "Interaction to Next Paint: how fast the page answers a click",
      width: "80px",
      align: "end",
      sortable: true,
      hideBelow: 1040,
      cell: (row) =>
        row.inpMs ? fmtMs(row.inpMs) : <span className="o-nil">–</span>,
    },
    {
      id: "ttfbMs",
      header: "TTFB",
      help: "Time to First Byte: how long the server took to start answering",
      width: "84px",
      align: "end",
      sortable: true,
      hideBelow: 1120,
      cell: (row) =>
        row.ttfbMs ? fmtMs(row.ttfbMs) : <span className="o-nil">–</span>,
    },
  ];

  const open = (row: PerformanceRowData) => {
    if (!canOpen(row)) return;
    void navigate({
      to: "/p/$projectId/audit/issues/$resultId",
      params: { projectId, resultId: row.id },
      search: { auditId, category: "performance" },
    });
  };

  return (
    <>
      <div className="o-tab-tools">
        <label className="o-field o-search-field">
          <MagnifyingGlassIcon aria-hidden />
          <input
            value={filters.query}
            placeholder="Search pages"
            aria-label="Search Lighthouse checks by page"
            onChange={(event) => set({ query: event.target.value })}
          />
          {filters.query ? (
            <button
              type="button"
              className="o-clear"
              aria-label="Clear search"
              onClick={() => set({ query: "" })}
            >
              <XIcon aria-hidden />
            </button>
          ) : null}
        </label>
        <FilterChips chips={chips} />
        <PerformanceFilterSheet
          rows={rows}
          filters={filters}
          hasChips={chips.length > 0}
          onApply={setFilters}
        />
        <span className="o-grow" />
        <span className="o-tools-count o-tnum">
          {filtered
            ? `${fmtInt(visible.length)} of ${fmtInt(rows.length)} checks`
            : `${fmtInt(rows.length)} checks`}
        </span>
      </div>
      {visible.length === 0 ? (
        <SectionMessage
          icon={MagnifyingGlassMinusIcon}
          title="No checks match"
          divider
          actions={
            <button
              type="button"
              className="o-btn o-btn-secondary o-sm"
              onClick={() => setFilters(EMPTY_PERFORMANCE_FILTERS)}
            >
              Clear search and filters
            </button>
          }
        />
      ) : (
        <>
          <DataGrid
            label="Lighthouse checks"
            columns={columns}
            rows={visible}
            getRowId={(row) => row.id}
            sort={sort}
            onSort={(field) =>
              setSort((current) =>
                current.field === field
                  ? { field, dir: current.dir === "asc" ? "desc" : "asc" }
                  : {
                      field,
                      dir:
                        field === "pagePath" || field.endsWith("Score")
                          ? "asc"
                          : "desc",
                    },
              )
            }
            onRowOpen={open}
            actionsWidth="96px"
            rowActions={(row) =>
              canOpen(row) ? (
                <button
                  type="button"
                  className="o-btn o-btn-quiet o-sm"
                  onClick={() => open(row)}
                >
                  Issues
                  <CaretRightIcon aria-hidden />
                </button>
              ) : null
            }
          />
          <footer className="o-res-foot">
            <span>
              Scores:{" "}
              <span className="o-score-key" data-band="good">
                90+ good
              </span>
              <span className="o-score-key" data-band="fair">
                50–89 needs work
              </span>
              <span className="o-score-key" data-band="poor">
                under 50 poor
              </span>
            </span>
          </footer>
        </>
      )}
    </>
  );
}
