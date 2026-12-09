import { useQuery } from "@tanstack/react-query";
import { DataGrid, type GridColumn } from "@/client/components/optic";
import { QueryError } from "@/client/components/QueryState";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/client/components/ui/sheet";
import { BingConnectionLost } from "@/client/features/bing/BingConnectionNotices";
import {
  bingErrorMessage,
  bingLiveQueryOptions,
  bingProjectKey,
  formatBingPosition,
  type BingDates,
} from "@/client/features/bing/bingQueries";
import {
  formatCount,
  formatCtr,
} from "@/client/features/search-performance/SearchPerformanceColumns";
import { GhostRows } from "@/client/features/settings/optic/layout";
import { getBingDrilldown } from "@/serverFunctions/bing";

export type BingDrilldownTarget = { page: string } | { query: string };

type DrilldownRow = Extract<
  Awaited<ReturnType<typeof getBingDrilldown>>,
  { connected: true }
>["rows"][number];

function columns(keyLabel: string): GridColumn<DrilldownRow>[] {
  return [
    {
      id: "key",
      header: keyLabel,
      width: "minmax(140px, 1fr)",
      cell: (row) => <span title={row.key}>{row.key}</span>,
    },
    {
      id: "clicks",
      header: "Clicks",
      width: "68px",
      align: "end",
      cell: (row) => formatCount(row.clicks),
    },
    {
      id: "impressions",
      header: "Impr.",
      width: "68px",
      align: "end",
      cell: (row) => formatCount(row.impressions),
    },
    {
      id: "ctr",
      header: "CTR",
      width: "68px",
      align: "end",
      cell: (row) => formatCtr(row.ctr),
    },
    {
      id: "position",
      header: "Pos.",
      width: "60px",
      align: "end",
      cell: (row) => formatBingPosition(row.avgImpressionPosition),
    },
  ];
}

/**
 * The queries one page ranked for, or the pages that ranked for one query,
 * asked live from Bing. Bing answers from its own window of about six months,
 * so ranges older than that come back empty here even when the tables above
 * show OpenSEO's stored history.
 */
export function BingDrilldownSheet({
  projectId,
  target,
  dates,
  onClose,
}: {
  projectId: string;
  target: BingDrilldownTarget | null;
  dates: BingDates;
  onClose: () => void;
}) {
  const drilldownQuery = useQuery({
    queryKey: [...bingProjectKey(projectId), "drilldown", target, dates],
    queryFn: () =>
      getBingDrilldown({ data: { projectId, ...dates, ...target } }),
    enabled: target !== null,
    ...bingLiveQueryOptions,
  });
  const isPage = target !== null && "page" in target;
  const result = drilldownQuery.data;

  return (
    <Sheet
      open={target !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <SheetContent className="w-full overflow-y-auto sm:max-w-xl">
        <SheetHeader>
          <SheetTitle className="break-all pr-8">
            {target ? ("page" in target ? target.page : target.query) : ""}
          </SheetTitle>
          <SheetDescription>
            {isPage
              ? "The queries this page appeared for on Bing"
              : "The pages that appeared for this query on Bing"}
            , live from Bing for the selected dates.
          </SheetDescription>
        </SheetHeader>
        <div className="fk-sheet">
          {drilldownQuery.isPending ? (
            <GhostRows rows={4} label="Loading from Bing" />
          ) : drilldownQuery.isError ? (
            <QueryError
              cause={drilldownQuery.error}
              fallback={bingErrorMessage(
                drilldownQuery.error,
                "Couldn't load this from Bing.",
              )}
              onRetry={() => void drilldownQuery.refetch()}
              isRetrying={drilldownQuery.isFetching}
            />
          ) : !result?.connected ? (
            <BingConnectionLost projectId={projectId} reason={result?.reason} />
          ) : result.rows.length === 0 ? (
            <p className="text-(--o-ink-2)">
              Bing has no data for this in the selected dates. Bing keeps about
              six months, so try a more recent range.
            </p>
          ) : (
            <DataGrid
              label={isPage ? "Queries for this page" : "Pages for this query"}
              columns={columns(isPage ? "Query" : "Page")}
              rows={result.rows}
              getRowId={(row) => row.key}
            />
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
