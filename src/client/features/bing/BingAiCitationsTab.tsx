import { useQuery } from "@tanstack/react-query";
import { CaretRightIcon } from "@phosphor-icons/react";
import { DataGrid, type GridColumn } from "@/client/components/optic";
import { QueryError } from "@/client/components/QueryState";
import { StatTile, StatTiles } from "@/client/components/StatTile";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/client/components/ui/collapsible";
import { BingAiCsvImportForm } from "@/client/features/bing/BingAiCsvImportForm";
import { BingCitationsChart } from "@/client/features/bing/BingCharts";
import {
  bingAiCitationsOptions,
  bingErrorMessage,
  formatBingDay,
} from "@/client/features/bing/bingQueries";
import { formatCount } from "@/client/features/search-performance/SearchPerformanceColumns";
import { GhostRows } from "@/client/features/settings/optic/layout";

type TopRow = { key: string; citations: number };

function ImportHelp() {
  return (
    <p className="fk-text">
      Bing shows how often Copilot and Bing&rsquo;s AI answers cite your site in
      Bing Webmaster Tools → AI Performance, but it has no API for it yet.
      Export the report there as CSV (citations per day, cited pages, or
      grounding queries) and import it here. Each import adds to the history;
      importing the same file twice changes nothing.
    </p>
  );
}

function TopTable({
  title,
  keyLabel,
  rows,
}: {
  title: string;
  keyLabel: string;
  rows: TopRow[];
}) {
  const columns: GridColumn<TopRow>[] = [
    {
      id: "key",
      header: keyLabel,
      width: "minmax(160px, 1fr)",
      cell: (row) => <span title={row.key}>{row.key}</span>,
    },
    {
      id: "citations",
      header: "Citations",
      width: "104px",
      align: "end",
      cell: (row) => formatCount(row.citations),
    },
  ];
  return (
    <section className="min-w-0">
      <div className="fk-sub">
        <h3>{title}</h3>
      </div>
      {rows.length === 0 ? (
        <p className="fk-text">None imported for these dates.</p>
      ) : (
        <DataGrid
          label={title}
          columns={columns}
          rows={rows}
          getRowId={(row) => row.key}
        />
      )}
    </section>
  );
}

/** AI citations from imported AI Performance exports, and the import. */
export function BingAiCitationsTab({
  projectId,
  days,
  canImport,
}: {
  projectId: string;
  days: number;
  canImport: boolean;
}) {
  const citationsQuery = useQuery(bingAiCitationsOptions(projectId, days));

  if (citationsQuery.isPending) {
    return (
      <div className="fk-wait">
        <GhostRows rows={6} label="Loading AI citations" />
      </div>
    );
  }
  if (citationsQuery.isError) {
    return (
      <div className="fk-pad">
        <QueryError
          cause={citationsQuery.error}
          fallback={bingErrorMessage(
            citationsQuery.error,
            "Couldn't load AI citations.",
          )}
          onRetry={() => void citationsQuery.refetch()}
          isRetrying={citationsQuery.isFetching}
        />
      </div>
    );
  }
  const citations = citationsQuery.data;
  const importForm = canImport ? (
    <BingAiCsvImportForm projectId={projectId} />
  ) : (
    <p className="fk-text">
      An owner or admin can import AI Performance exports.
    </p>
  );

  if (!citations.hasData) {
    return (
      <div className="fk-pad">
        <h3 className="o-sub-title">No AI citation data for these dates</h3>
        <ImportHelp />
        {importForm}
      </div>
    );
  }

  return (
    <>
      <StatTiles>
        <StatTile
          label="AI citations"
          value={formatCount(citations.totalCitations)}
          hint={`${formatBingDay(citations.range.startDate)} – ${formatBingDay(citations.range.endDate)}, ending on the newest imported day`}
        />
      </StatTiles>
      {citations.daily.length > 0 ? (
        <div className="fk-chart">
          <BingCitationsChart data={citations.daily} />
        </div>
      ) : null}
      <div className="fk-pair fk-pair-flush">
        <TopTable
          title="Top cited pages"
          keyLabel="Page"
          rows={citations.topPages.map((row) => ({
            key: row.url,
            citations: row.citations,
          }))}
        />
        <TopTable
          title="Top grounding queries"
          keyLabel="Query"
          rows={citations.topQueries.map((row) => ({
            key: row.query,
            citations: row.citations,
          }))}
        />
      </div>
      <Collapsible className="fk-more">
        <CollapsibleTrigger className="o-ws-disclose">
          <CaretRightIcon aria-hidden />
          Import another export
        </CollapsibleTrigger>
        <CollapsibleContent className="fk-more-body">
          <ImportHelp />
          {importForm}
        </CollapsibleContent>
      </Collapsible>
    </>
  );
}
