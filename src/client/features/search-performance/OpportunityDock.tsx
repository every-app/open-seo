import { useReadOnly } from "@/client/features/team/readOnly";
import { Link } from "@tanstack/react-router";
import { useAgentAccess } from "@/client/features/agent/useAgentAccess";
import type { FilterInput } from "./searchPerformanceQueries";
import {
  CopyIcon,
  FloppyDiskIcon,
  MagnifyingGlassIcon,
} from "@phosphor-icons/react";
import { SelectionDock, Spinner } from "@/client/components/optic";
import { copyQueries, useSaveQueriesAsKeywords } from "./actions";
import type { OpportunityRow, Report } from "./SearchPerformanceColumns";
import { TrackRankingsMenu } from "./TrackRankingsMenu";

export function OpportunityDock({
  projectId,
  opportunities,
  filters,
  range,
  picked,
  onPickedChange,
}: {
  projectId: string;
  opportunities: OpportunityRow[];
  filters: FilterInput;
  range?: Report["range"];
  picked: Set<string>;
  onPickedChange: (next: Set<string>) => void;
}) {
  const queries = [...picked];
  const readOnly = useReadOnly();
  const access = useAgentAccess(readOnly ? undefined : projectId);
  const scope = [
    range ? range.startDate + " to " + range.endDate : filters.dateRange,
    filters.searchType,
    filters.searchScope,
    filters.device,
    filters.country,
    filters.brand,
    filters.pageFilter &&
      `page ${filters.pageFilter.operator} ${filters.pageFilter.expression}`,
    filters.queryFilter &&
      `query ${filters.queryFilter.operator} ${filters.queryFilter.expression}`,
  ]
    .filter(Boolean)
    .join(", ");
  const rows = opportunities
    .filter((row) => picked.has(row.query))
    .map(
      (row) =>
        `• ${row.query} — ${row.page} (${row.clicks} clicks, ${row.impressions} impressions, position ${row.position.toFixed(1)})`,
    );
  const text = `Investigate these Search Console opportunities (${scope}). What should I change first, and which queries should I track?\n\n${rows.join("\n")}`;
  const clear = () => onPickedChange(new Set());
  const save = useSaveQueriesAsKeywords(projectId, clear);
  return (
    <SelectionDock
      count={picked.size}
      total={opportunities.length}
      noun={{ one: "query selected", many: "queries selected" }}
      onSelectAll={() =>
        onPickedChange(new Set(opportunities.map((row) => row.query)))
      }
      onClear={clear}
    >
      {!readOnly &&
        access.data &&
        (text.length > 12000 ? (
          <button
            type="button"
            className="o-btn o-btn-quiet"
            disabled
            title="Select fewer queries to investigate"
            aria-label="Select fewer queries to investigate"
          >
            <MagnifyingGlassIcon aria-hidden />
            <span className="o-t">Investigate</span>
          </button>
        ) : (
          <Link
            className="o-btn o-btn-quiet"
            to="/agent"
            search={{ project: projectId }}
            aria-label="Investigate"
            state={{ agentRequest: { projectId, text } }}
          >
            <MagnifyingGlassIcon aria-hidden />
            <span className="o-t">Investigate</span>
          </Link>
        ))}
      <button
        type="button"
        className="o-btn o-btn-quiet"
        onClick={() => void copyQueries(queries)}
      >
        <CopyIcon aria-hidden />
        <span className="o-t">Copy</span>
      </button>
      {!readOnly && (
        <>
          <button
            type="button"
            className="o-btn o-btn-quiet"
            disabled={save.isPending}
            onClick={() => save.mutate(queries)}
          >
            {save.isPending ? (
              <Spinner size="xs" />
            ) : (
              <FloppyDiskIcon aria-hidden />
            )}
            <span className="o-t">Save as keywords</span>
          </button>
          <TrackRankingsMenu
            projectId={projectId}
            queries={queries}
            onAdded={clear}
          />
        </>
      )}
    </SelectionDock>
  );
}
