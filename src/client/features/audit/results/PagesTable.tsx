import { useEffect, useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import {
  WarningIcon,
  TreeStructureIcon,
  ArrowClockwiseIcon,
  MagnifyingGlassIcon,
  MagnifyingGlassMinusIcon,
  XIcon,
} from "@phosphor-icons/react";
import {
  DataGrid,
  fmtInt,
  Pager,
  SectionMessage,
  Spinner,
  type GridSort,
} from "@/client/components/optic";
import { getAuditPages } from "@/serverFunctions/audit";
import { auditPagesSortFields } from "@/types/schemas/audit";
import {
  EMPTY_PAGES_FILTERS,
  toPagesQuery,
  type PagesFilters,
} from "@/client/features/audit/results/AuditResultsTableFilterLogic";
import {
  displayPath,
  useIssueCountsByPage,
  type AuditRef,
} from "@/client/features/audit/results/issueData";
import { pageColumns } from "@/client/features/audit/results/pageColumns";
import { errorText } from "@/client/features/audit/display";
import { FilterChips } from "@/client/features/audit/results/filterParts";
import {
  chipsFor,
  PagesFilterSheet,
  PagesGhost,
} from "@/client/features/audit/results/pagesFilters";

const PAGE_SIZE = 100;

/**
 * Every crawled page. Filtering, sorting and paging run in the database: a
 * 10,000-page audit is too big to send to the browser in one response.
 */
export function PagesTable({
  auditRef,
  canonicalHost,
  totalCount,
  issueCount,
  onShowPage,
}: {
  auditRef: AuditRef;
  canonicalHost: string;
  totalCount: number;
  issueCount: number;
  onShowPage: (url: string) => void;
}) {
  const [page, setPage] = useState(1);
  const [filters, setFilters] = useState<PagesFilters>(EMPTY_PAGES_FILTERS);
  const [search, setSearch] = useState("");
  // URL order reads as a site inventory.
  const [sort, setSort] = useState<GridSort>({ field: "url", dir: "asc" });
  const issueCounts = useIssueCountsByPage(auditRef, issueCount);

  // The search box filters after a short pause, not on every key.
  useEffect(() => {
    const id = window.setTimeout(() => {
      setFilters((current) =>
        current.query === search ? current : { ...current, query: search },
      );
      setPage(1);
    }, 250);
    return () => window.clearTimeout(id);
  }, [search]);

  const applyFilters = (patch: Partial<PagesFilters>) => {
    setFilters((current) => ({ ...current, ...patch }));
    setPage(1);
  };

  const pagesQuery = useQuery({
    queryKey: ["audit-pages", auditRef, filters, sort, page],
    queryFn: () =>
      getAuditPages({
        data: {
          ...auditRef,
          ...toPagesQuery(filters),
          sort:
            auditPagesSortFields.find((field) => field === sort.field) ?? "url",
          order: sort.dir,
          page,
          pageSize: PAGE_SIZE,
        },
      }),
    placeholderData: keepPreviousData,
  });
  const rows = pagesQuery.data?.rows ?? [];
  const filteredCount = pagesQuery.data?.totalCount ?? 0;
  const pageCount = Math.ceil(filteredCount / PAGE_SIZE);
  const chips = chipsFor(filters, applyFilters);
  const filtered = chips.length > 0 || filters.query.trim() !== "";

  const columns = pageColumns(canonicalHost, issueCounts);

  return (
    <>
      <div className="o-tab-tools">
        <label className="o-field o-search-field">
          <MagnifyingGlassIcon aria-hidden />
          <input
            value={search}
            placeholder="Search URLs and titles"
            aria-label="Search pages by URL or title"
            onChange={(event) => setSearch(event.target.value)}
          />
          {search ? (
            <button
              type="button"
              className="o-clear"
              aria-label="Clear search"
              onClick={() => setSearch("")}
            >
              <XIcon aria-hidden />
            </button>
          ) : null}
        </label>
        <FilterChips chips={chips} />
        <PagesFilterSheet
          auditRef={auditRef}
          filters={filters}
          hasChips={chips.length > 0}
          totalCount={totalCount}
          onApply={(next) => applyFilters(next)}
        />
        <span className="o-grow" />
        <span className="o-tools-count o-tnum" aria-live="polite">
          {pagesQuery.isFetching && !pagesQuery.isPending ? (
            <Spinner size="xs" label="Updating" />
          ) : null}
          {filtered
            ? `${fmtInt(filteredCount)} of ${fmtInt(totalCount)} pages`
            : `${fmtInt(totalCount)} pages`}
        </span>
      </div>

      {pagesQuery.isError && rows.length > 0 ? (
        <div className="o-error-strip" role="alert">
          <WarningIcon aria-hidden />
          <span>Couldn't update the pages. Showing the last results.</span>
          <button
            type="button"
            className="o-btn o-btn-secondary o-sm"
            onClick={() => void pagesQuery.refetch()}
          >
            Try again
          </button>
        </div>
      ) : null}

      {pagesQuery.isPending ? (
        <PagesGhost />
      ) : pagesQuery.isError && rows.length === 0 ? (
        <SectionMessage
          icon={WarningIcon}
          tone="bad"
          title="Couldn't load the pages"
          divider
          actions={
            <button
              type="button"
              className="o-btn o-btn-secondary o-sm"
              disabled={pagesQuery.isFetching}
              onClick={() => void pagesQuery.refetch()}
            >
              {pagesQuery.isFetching ? (
                <Spinner size="xs" />
              ) : (
                <ArrowClockwiseIcon aria-hidden />
              )}
              Try again
            </button>
          }
        >
          {errorText(pagesQuery.error, "Something went wrong.")}
        </SectionMessage>
      ) : rows.length === 0 ? (
        <SectionMessage
          icon={MagnifyingGlassMinusIcon}
          title={filtered ? "No pages match" : "No pages crawled"}
          divider
          actions={
            filtered ? (
              <button
                type="button"
                className="o-btn o-btn-secondary o-sm"
                onClick={() => {
                  setSearch("");
                  applyFilters({ ...EMPTY_PAGES_FILTERS });
                }}
              >
                Clear search and filters
              </button>
            ) : null
          }
        />
      ) : (
        <>
          <div data-refreshing={pagesQuery.isPlaceholderData ? "" : undefined}>
            <DataGrid
              virtualize
              label="Pages"
              columns={columns}
              rows={rows}
              getRowId={(row) => row.id}
              sort={sort}
              onSort={(field) => {
                setSort((current) =>
                  current.field === field
                    ? { field, dir: current.dir === "asc" ? "desc" : "asc" }
                    : {
                        field,
                        dir:
                          field === "url" || field === "title" ? "asc" : "desc",
                      },
                );
                setPage(1);
              }}
              actionsWidth="48px"
              rowActions={(row) =>
                issueCounts?.has(row.url) ? (
                  <button
                    type="button"
                    className="o-btn o-btn-quiet o-sm o-icon-btn"
                    aria-label={`Every issue on ${displayPath(row.url, canonicalHost)}`}
                    title="Every issue on this page"
                    onClick={() => onShowPage(row.url)}
                  >
                    <TreeStructureIcon aria-hidden />
                  </button>
                ) : null
              }
            />
          </div>
          <footer className="o-res-foot">
            <span className="o-tnum">
              {pageCount > 1
                ? `${fmtInt((page - 1) * PAGE_SIZE + 1)}–${fmtInt(Math.min(page * PAGE_SIZE, filteredCount))} of ${fmtInt(filteredCount)} pages`
                : `${fmtInt(filteredCount)} ${filteredCount === 1 ? "page" : "pages"}`}
            </span>
            <Pager page={page} pageCount={pageCount} onPage={setPage} />
          </footer>
        </>
      )}
    </>
  );
}
