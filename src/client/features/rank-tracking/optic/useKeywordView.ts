import { keywordLimitMessage } from "@/shared/rank-tracking";
import { useEffect, useMemo, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import type { GridSort } from "@/client/components/optic";
import {
  filterValuesFromSearch,
  filterValuesToSearch,
} from "@/client/lib/filterSearchParams";
import { useMoney } from "@/client/lib/useMoney";
import { captureClientEvent } from "@/client/lib/posthog";
import { removeTrackingKeywords } from "@/serverFunctions/rank-tracking";
import type { RankTrackingRow } from "@/types/schemas/rank-tracking";
import {
  rankTrackingDetailSearchSchema,
  type RankTrackingDetailSearch,
} from "@/types/schemas/rank-tracking-search";
import {
  applyFilters,
  EMPTY_FILTERS,
  type Filters,
} from "../RankTrackingFilters";
import type { AddKeywordsResult } from "./AddKeywordsDialog";
import type { PageSize } from "./KeywordsPanel";
import { sortColumn, sortRows, type SortField } from "./KeywordTable";
import type { Device } from "./positions";

/**
 * What the keyword table shows: the URL's filters and sort applied to the
 * rows, the page in view, and the selection.
 */
export function useKeywordView({
  allRows,
  search,
  onSearchChange,
  device,
}: {
  allRows: RankTrackingRow[];
  search: RankTrackingDetailSearch;
  onSearchChange: (update: Partial<RankTrackingDetailSearch>) => void;
  device: Device;
}) {
  // The filter sheet edits a draft and commits once, when it closes.
  const filters = useMemo(
    () => filterValuesFromSearch(search, EMPTY_FILTERS),
    [search],
  );
  const setFilters = (next: Filters) =>
    onSearchChange(filterValuesToSearch<RankTrackingDetailSearch>(next));

  // A position sort for the hidden device falls back to the default.
  const defaultSort: SortField =
    device === "desktop" ? "desktopPosition" : "mobilePosition";
  const otherDevice =
    (search.sort === "desktopPosition" && device !== "desktop") ||
    (search.sort === "mobilePosition" && device !== "mobile");
  const sortField: SortField =
    !search.sort || otherDevice ? defaultSort : search.sort;
  const sortDir = search.sort && search.order === "desc" ? "desc" : "asc";
  const sort: GridSort = { field: sortColumn(sortField), dir: sortDir };
  const onSort = (column: string) => {
    const field = rankTrackingDetailSearchSchema.shape.sort.parse(
      column === "position" ? defaultSort : column,
    );
    if (!field) return;
    // Positions and words read best ascending; metrics, largest first.
    const firstDir =
      field === "keyword" || column === "position" ? "asc" : "desc";
    const flipped = sortDir === "asc" ? "desc" : "asc";
    const dir = field === sortField ? flipped : firstDir;
    onSearchChange({ sort: field, order: dir === "desc" ? "desc" : undefined });
  };

  const money = useMoney();
  const filtered = useMemo(
    () => sortRows(applyFilters(allRows, filters, money), sortField, sortDir),
    [allRows, filters, money, sortField, sortDir],
  );

  // A page belongs to one sort and one set of filters; under another, the
  // table shows its first page. A refetch during a check keeps the page.
  const pageKey = `${sortField}:${sortDir}:${JSON.stringify(filters)}`;
  const [paging, setPaging] = useState<{
    page: number;
    size: PageSize;
    key: string;
  }>({ page: 1, size: 100, key: pageKey });
  const pageSize = paging.size;
  const pageCount = Math.max(1, Math.ceil(filtered.length / pageSize));
  const page = paging.key === pageKey ? Math.min(paging.page, pageCount) : 1;
  const pageRows = filtered.slice((page - 1) * pageSize, page * pageSize);

  // Only rows the filters still show count as selected.
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const selectedRows = filtered.filter((row) =>
    selected.has(row.trackingKeywordId),
  );
  useEffect(() => {
    if (selected.size > 0 && selectedRows.length === 0) setSelected(new Set());
  }, [selected.size, selectedRows.length]);

  return {
    filters,
    setFilters,
    sort,
    onSort,
    filtered,
    page,
    pageSize,
    pageRows,
    setPage: (next: number) =>
      setPaging({ page: next, size: pageSize, key: pageKey }),
    setPageSize: (size: PageSize) => setPaging({ page: 1, size, key: pageKey }),
    selected,
    setSelected,
    selectedRows,
  };
}

export function useRemoveKeywords(
  projectId: string,
  configId: string,
  onDone: () => void,
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (keywordIds: string[]) =>
      removeTrackingKeywords({ data: { projectId, configId, keywordIds } }),
    onSuccess: (result) => {
      onDone();
      void queryClient.invalidateQueries({
        queryKey: ["rankTrackingResults", projectId, configId],
      });
      void queryClient.invalidateQueries({
        queryKey: ["rankTrackingCostEstimate", projectId, configId],
      });
      toast.success(
        `${result.removed} keyword${result.removed !== 1 ? "s" : ""} removed`,
      );
    },
  });
}

/** After keywords are added: refresh, then say what happens next. */
export function useKeywordsAdded(
  projectId: string,
  configId: string,
  paid: boolean,
  onDone: () => void,
) {
  const queryClient = useQueryClient();
  return (result: AddKeywordsResult) => {
    for (const key of [
      "rankTrackingCostEstimate",
      "rankTrackingResults",
      "rankTrackingLatestRun",
    ]) {
      void queryClient.invalidateQueries({
        queryKey: [key, projectId, configId],
      });
    }
    onDone();
    captureClientEvent("rank_tracking:keywords_add");
    if (result.added > 0 || !result.overLimit) {
      toast.success(
        `${result.added} keyword${result.added !== 1 ? "s" : ""} added`,
      );
    }
    if (result.overLimit) {
      const { notAdded, limit } = result.overLimit;
      toast.warning(
        `${notAdded} keyword${notAdded !== 1 ? "s" : ""} not added. ${keywordLimitMessage(limit)}`,
      );
    }
    if (result.checkScheduledSoon) {
      toast.info("The scheduled check within the hour covers these keywords");
    } else if (!result.checkTriggered && result.added > 0 && paid) {
      toast.info("Use “Check now” to check these keywords");
    }
  };
}
