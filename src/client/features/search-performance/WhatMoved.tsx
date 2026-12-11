import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  WarningIcon,
  ArrowClockwiseIcon,
  TrendDownIcon,
  TrendUpIcon,
} from "@phosphor-icons/react";
import {
  DataGrid,
  Seg,
  Spinner,
  type GridColumn,
} from "@/client/components/optic";
import { getStandardErrorMessage } from "@/client/lib/error-messages";
import type { getSearchPerformanceChanges } from "@/serverFunctions/searchPerformance";
import type { SearchPerformanceTableDimension } from "@/types/schemas/search-performance";
import { ClickChange, PositionMove } from "./metrics";
import { formatCount, pagePath } from "./SearchPerformanceColumns";
import {
  changesQueryOptions,
  type DetailSelection,
  type FilterInput,
} from "./searchPerformanceQueries";

type ChangeRow = Extract<
  Awaited<ReturnType<typeof getSearchPerformanceChanges>>,
  { connected: true }
>["gained"][number];

function columns(
  dimension: SearchPerformanceTableDimension,
  showPosition: boolean,
): GridColumn<ChangeRow>[] {
  return [
    {
      id: "key",
      header: dimension === "query" ? "Query" : "Page",
      width: "minmax(120px, 1fr)",
      cell: (row) => (
        <span className="sp-key" title={row.key}>
          {dimension === "query" ? row.key : pagePath(row.key)}
        </span>
      ),
    },
    ...(showPosition
      ? [
          {
            id: "position",
            header: "Position",
            width: "112px",
            align: "end" as const,
            hideBelow: 420,
            help: "Average position before and after. Lower is better.",
            cell: (row: ChangeRow) => (
              <PositionMove from={row.prevPosition} to={row.position} />
            ),
          },
        ]
      : []),
    {
      id: "clicks",
      header: "Clicks",
      width: "68px",
      align: "end",
      cell: (row) => formatCount(row.clicks),
    },
    {
      id: "change",
      header: "Change",
      width: "72px",
      align: "end",
      cell: (row) => <ClickChange change={row.clicks - row.prevClicks} />,
    },
  ];
}

const GHOSTS = [64, 48, 72, 40, 56];

/**
 * The queries or pages that gained and lost the most clicks against the
 * previous period. Views without queries list pages only.
 */
export function WhatMoved({
  projectId,
  filterInput,
  hasQueries,
  showPosition,
  comparedWith,
  current,
  onOpen,
}: {
  projectId: string;
  filterInput: FilterInput;
  hasQueries: boolean;
  showPosition: boolean;
  /** "Oct 3 – Oct 30" */
  comparedWith: string;
  current: DetailSelection | null;
  onOpen: (selection: DetailSelection) => void;
}) {
  const [picked, setPicked] =
    useState<SearchPerformanceTableDimension>("query");
  const dimension = hasQueries ? picked : "page";
  const query = useQuery({
    ...changesQueryOptions(projectId, dimension, filterInput),
    // Keep the rows (dimmed) while the filters change, but not across the
    // Queries/Pages switch: query rows must not show under Pages.
    placeholderData: (previous, previousQuery) =>
      previousQuery?.queryKey[2] === dimension ? previous : undefined,
  });
  const noun = dimension === "query" ? "queries" : "pages";
  const changes = query.data?.connected ? query.data : null;

  const side = (kind: "gained" | "lost", rows: ChangeRow[] | null) => (
    <div className="sp-moved-side" data-kind={kind}>
      <h3 className="sp-moved-title">
        {kind === "gained" ? (
          <TrendUpIcon aria-hidden />
        ) : (
          <TrendDownIcon aria-hidden />
        )}
        {kind === "gained" ? "Gained clicks" : "Lost clicks"}
      </h3>
      {rows === null ? (
        <div className="o-tbl o-skeleton" aria-hidden>
          {GHOSTS.map((width, index) => (
            <div key={index} className="o-row sp-ghost-row">
              <span className="o-cell">
                <span className="o-ghost" style={{ width: `${width}%` }} />
              </span>
              <span className="o-cell">
                <span
                  className="o-ghost"
                  style={{ width: 32, marginLeft: "auto" }}
                />
              </span>
            </div>
          ))}
        </div>
      ) : rows.length === 0 ? (
        <p className="sp-moved-empty">
          No {noun} {kind === "gained" ? "gained" : "lost"} clicks.
        </p>
      ) : (
        <DataGrid
          label={`${noun} that ${kind === "gained" ? "gained" : "lost"} clicks`}
          columns={columns(dimension, showPosition)}
          rows={rows}
          getRowId={(row) => row.key}
          currentRowId={current?.dimension === dimension ? current.key : null}
          onRowOpen={(row) => onOpen({ dimension, key: row.key })}
        />
      )}
    </div>
  );

  return (
    <section
      className="o-panel o-thick o-cast sp-moved"
      aria-labelledby="sp-moved-title"
      aria-busy={query.isFetching || undefined}
      data-stale={query.isPlaceholderData ? "" : undefined}
    >
      <header className="o-res-head">
        <h2 className="o-panel-title" id="sp-moved-title">
          What moved
          <span className="o-count">vs {comparedWith}</span>
        </h2>
        <span className="o-grow" />
        {query.isFetching && changes ? <Spinner label="Updating" /> : null}
        {hasQueries ? (
          <Seg
            label="Show queries or pages"
            value={picked}
            onChange={setPicked}
            options={[
              { value: "query", label: "Queries" },
              { value: "page", label: "Pages" },
            ]}
          />
        ) : null}
      </header>
      {query.isError && !changes ? (
        <div className="o-error-strip" role="alert">
          <WarningIcon aria-hidden />
          <span>
            {getStandardErrorMessage(query.error, "Couldn't load what moved.")}
          </span>
          <button
            type="button"
            className="o-btn o-btn-secondary o-sm"
            disabled={query.isFetching}
            onClick={() => void query.refetch()}
          >
            {query.isFetching ? (
              <Spinner size="xs" />
            ) : (
              <ArrowClockwiseIcon aria-hidden />
            )}
            Try again
          </button>
        </div>
      ) : query.data && !query.data.connected ? null : (
        <div className="sp-moved-body">
          {side("gained", changes?.gained ?? null)}
          {side("lost", changes?.lost ?? null)}
        </div>
      )}
    </section>
  );
}
