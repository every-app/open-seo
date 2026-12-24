import { useReadOnly } from "@/client/features/team/readOnly";
import { Tool } from "@/client/navigation/items";
import { ToolPageHead } from "@/client/navigation/ToolPageHead";
import {
  createFileRoute,
  stripSearchParams,
  useNavigate,
} from "@tanstack/react-router";
import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { PageFrame, usePageShortcuts } from "@/client/components/optic";
import { ImportKeywordsDialog } from "@/client/features/saved-keywords/ImportKeywordsDialog";
import { SavedKeywordsDock } from "@/client/features/saved-keywords/SavedKeywordsBulkActionBar";
import { SavedKeywordsBulkTagsModal } from "@/client/features/saved-keywords/SavedKeywordsBulkTagsModal";
import { SavedKeywordsHeadActions } from "@/client/features/saved-keywords/SavedKeywordsHeader";
import { DeleteSavedKeywordsModal } from "@/client/features/saved-keywords/SavedKeywordsModals";
import { SavedKeywordsPanel } from "@/client/features/saved-keywords/SavedKeywordsPanel";
import { TagManagerDialog } from "@/client/features/saved-keywords/TagManagerDialog";
import {
  activeGroups,
  compileSavedKeywordsFilters,
  EMPTY_SAVED_KEYWORDS_FILTERS,
  type SavedKeywordsFilterValues,
} from "@/client/features/saved-keywords/savedKeywordsFilterTypes";
import { savedFirstPageOptions } from "@/client/features/saved-keywords/queries";
import { toSavedKeywordSort } from "@/client/features/saved-keywords/savedKeywordsUtils";
import { useSavedKeywordsExport } from "@/client/features/saved-keywords/useSavedKeywordsExport";
import { useTagManage } from "@/client/features/saved-keywords/useTagManage";
import { getStandardErrorMessage } from "@/client/lib/error-messages";
import {
  filterValuesFromSearch,
  filterValuesToSearch,
  normalizeFilterValues,
} from "@/client/lib/filterSearchParams";
import { useMoney } from "@/client/lib/useMoney";
import { captureClientEvent } from "@/client/lib/posthog";
import {
  exportSavedKeywords,
  getSavedKeywords,
  refreshSavedKeywordMetrics,
  removeSavedKeywords,
  updateSavedKeywordTags,
} from "@/serverFunctions/keywords";
import {
  savedKeywordsSearchSchema,
  type SavedKeywordsSearch,
} from "@/types/schemas/keywords";
import { pageHead } from "@/client/lib/pageHead";
import { currencyQueryOptions } from "@/client/features/settings/currencyQueries";
import { queryClient as appQueryClient } from "@/client/tanstack-db/queryClient";

export const Route = createFileRoute("/_app/p/$projectId/saved")({
  head: () => pageHead("Saved Keywords"),
  validateSearch: savedKeywordsSearchSchema,
  loaderDeps: ({ search: { page, size, sort, order } }) => ({
    page: page ?? 1,
    size,
    sort,
    order,
  }),
  // The project switcher keeps this page; selections and dialogs must not
  // follow.
  remountDeps: ({ params }) => params.projectId,
  search: {
    middlewares: [
      stripSearchParams({
        sort: "fetchedAt",
        order: "desc",
        page: 1,
        size: 50,
      }),
    ],
  },
  // The first page (or the unfiltered count when filtering) needs no
  // currency conversion. Fetch it while the user's currency loads.
  loader: ({ params, deps }) => {
    if (deps.page === 1)
      void appQueryClient.prefetchQuery(
        savedFirstPageOptions(params.projectId, deps),
      );
    return appQueryClient.ensureQueryData(currencyQueryOptions());
  },
  component: SavedKeywordsPage,
});

type OpenDialog = "import" | "tag" | "delete" | "manage" | null;

function SavedKeywordsPage() {
  const readOnly = useReadOnly();
  const { projectId } = Route.useParams();
  const search = Route.useSearch();
  const navigate = useNavigate({ from: Route.fullPath });
  const queryClient = useQueryClient();
  const setSearch = useCallback(
    (update: Partial<SavedKeywordsSearch>) => {
      void navigate({
        search: (prev) => ({ ...prev, ...update }),
        replace: true,
      });
    },
    [navigate],
  );

  const selectedTagIds = useMemo(() => search.tags ?? [], [search.tags]);
  const page = search.page ?? 1;
  const pageSize = search.size ?? 50;
  // `createdAt` is the server's insertion order: no column shows as sorted.
  const sort = toSavedKeywordSort(search.sort ?? "fetchedAt");
  const order = search.order ?? "desc";
  const [dialog, setDialog] = useState<OpenDialog>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [removeError, setRemoveError] = useState<string | null>(null);
  const [wantAllRows, setWantAllRows] = useState(false);

  const { include, exclude, minVol, maxVol, minCpc, maxCpc, minKd, maxKd } =
    search;
  const filterValues = useMemo(
    () =>
      filterValuesFromSearch(
        { include, exclude, minVol, maxVol, minCpc, maxCpc, minKd, maxKd },
        EMPTY_SAVED_KEYWORDS_FILTERS,
      ),
    [include, exclude, minVol, maxVol, minCpc, maxCpc, minKd, maxKd],
  );
  const money = useMoney();
  const appliedFilters = useMemo(
    () => compileSavedKeywordsFilters(filterValues, money),
    [filterValues, money],
  );
  const filtered =
    selectedTagIds.length > 0 || activeGroups(filterValues).length > 0;

  const setFilters = useCallback(
    (values: SavedKeywordsFilterValues) =>
      setSearch({
        ...filterValuesToSearch<SavedKeywordsSearch>(
          normalizeFilterValues(values, EMPTY_SAVED_KEYWORDS_FILTERS),
        ),
        page: undefined,
      }),
    [setSearch],
  );
  const setSelectedTagIds = useCallback(
    (tagIds: string[]) =>
      setSearch({
        tags: tagIds.length > 0 ? tagIds : undefined,
        page: undefined,
      }),
    [setSearch],
  );
  const clearAll = () =>
    setSearch({
      ...filterValuesToSearch<SavedKeywordsSearch>(
        EMPTY_SAVED_KEYWORDS_FILTERS,
      ),
      tags: undefined,
      page: undefined,
    });
  const needAllRows = useCallback(() => setWantAllRows(true), []);

  const queryInput = {
    projectId,
    ...appliedFilters,
    tagIds: selectedTagIds.length > 0 ? selectedTagIds : undefined,
    page,
    pageSize,
    sort,
    order,
  };
  const savedKeywordsQuery = useQuery({
    queryKey: ["savedKeywords", projectId, queryInput],
    queryFn: () => getSavedKeywords({ data: queryInput }),
    placeholderData: keepPreviousData,
  });
  const { data } = savedKeywordsQuery;
  // The project's whole list, for "42 of 149". Unfiltered, it is the query
  // above, so this only runs while filters or tags are on.
  const totalQuery = useQuery({
    ...savedFirstPageOptions(projectId, search),
    placeholderData: keepPreviousData,
    enabled: filtered,
  });
  // Every saved keyword, loaded when the filter sheet needs counts.
  const allRowsQuery = useQuery({
    queryKey: ["savedKeywords", projectId, "all"],
    queryFn: () => exportSavedKeywords({ data: { projectId } }),
    enabled: wantAllRows,
  });

  const rows = data?.rows ?? [];
  const tags = data?.tags ?? [];
  const shown = data?.totalCount ?? 0;
  const total = filtered
    ? (totalQuery.data?.totalCount ?? null)
    : (data?.totalCount ?? null);
  // The count failed, not still loading: the page shows the error instead.
  const totalFailed = filtered
    ? totalQuery.isError && !totalQuery.data
    : savedKeywordsQuery.isError && !data;
  const selectedRows = rows.filter((row) => selected.has(row.id));
  const selectedIds = selectedRows.map((row) => row.id);

  const tagFilterKey = selectedTagIds.join("|");
  useEffect(() => {
    setSelected(new Set());
  }, [page, pageSize, appliedFilters, tagFilterKey, sort, order]);

  usePageShortcuts({
    f: () =>
      document
        .querySelector<HTMLButtonElement>(".o-sk-panel [data-filter-trigger]")
        ?.click(),
  });

  const invalidateSavedKeywords = () =>
    queryClient.invalidateQueries({ queryKey: ["savedKeywords", projectId] });

  const removeMutation = useMutation({
    mutationFn: (savedKeywordIds: string[]) =>
      removeSavedKeywords({ data: { projectId, savedKeywordIds } }),
    onSuccess: (result) => {
      setSelected(new Set());
      setDialog(null);
      setRemoveError(null);
      void invalidateSavedKeywords();
      captureClientEvent("saved_keywords:bulk_remove", {
        count: result.deletedCount,
      });
      toast.success(
        `${result.deletedCount} keyword${result.deletedCount !== 1 ? "s" : ""} deleted`,
      );
    },
    onError: (error) => {
      setRemoveError(getStandardErrorMessage(error, "Delete failed."));
    },
  });

  const tagMutation = useMutation({
    mutationFn: (input: {
      savedKeywordIds: string[];
      addTags?: string[];
      removeTagIds?: string[];
    }) => updateSavedKeywordTags({ data: { projectId, ...input } }),
    onSuccess: (result) => {
      setSelected(new Set());
      setDialog(null);
      void invalidateSavedKeywords();
      toast.success(
        `Updated tags for ${result.taggedCount} keyword${result.taggedCount !== 1 ? "s" : ""}`,
      );
    },
  });

  const refreshMetricsMutation = useMutation({
    mutationFn: () => refreshSavedKeywordMetrics({ data: { projectId } }),
    onSuccess: (result) => {
      void invalidateSavedKeywords();
      toast.success(
        `Updated stats for ${result.updated} keyword${result.updated !== 1 ? "s" : ""}`,
      );
    },
  });

  const tagManage = useTagManage(projectId);
  const exporter = useSavedKeywordsExport({
    projectId,
    ...appliedFilters,
    tagIds: queryInput.tagIds,
    sort,
    order,
  });

  const handleDeleteTag = async (tagId: string) => {
    const ok = await tagManage.deleteTag(tagId);
    if (ok && selectedTagIds.includes(tagId)) {
      setSelectedTagIds(selectedTagIds.filter((id) => id !== tagId));
    }
  };

  return (
    <div className="o-area-saved-keywords o-sk-page">
      <PageFrame
        head={
          <ToolPageHead
            tool={Tool.Keywords}
            description={
              readOnly
                ? "Browse and export this project’s saved keywords."
                : "Keywords you saved from research or imported. Tag them into lists, then export the ones you’ll work on."
            }
            actions={
              // Shown while the count loads, so phones don't push the panel
              // down when it arrives; an empty project has its own actions.
              !readOnly && total !== 0 && !totalFailed ? (
                <SavedKeywordsHeadActions
                  total={total}
                  refreshing={refreshMetricsMutation.isPending}
                  onImport={() => setDialog("import")}
                  onRefreshMetrics={() => refreshMetricsMutation.mutate()}
                />
              ) : null
            }
          />
        }
        dock={
          rows.length > 0 ? (
            <SavedKeywordsDock
              selectedRows={selectedRows}
              pageCount={rows.length}
              onTag={() => setDialog("tag")}
              onExport={(format) =>
                void exporter.exportSelection(format, selectedRows)
              }
              onDelete={() => {
                setRemoveError(null);
                setDialog("delete");
              }}
              onClear={() => setSelected(new Set())}
            />
          ) : null
        }
      >
        <SavedKeywordsPanel
          projectId={projectId}
          rows={rows}
          shown={shown}
          total={total}
          hasData={data !== undefined}
          fetching={savedKeywordsQuery.isPlaceholderData}
          loadError={
            savedKeywordsQuery.isError
              ? {
                  message: getStandardErrorMessage(
                    savedKeywordsQuery.error,
                    "Saved keywords didn't load.",
                  ),
                  retry: () => void savedKeywordsQuery.refetch(),
                  retrying: savedKeywordsQuery.isFetching,
                }
              : null
          }
          tags={tags}
          selectedTagIds={selectedTagIds}
          onTagsChange={setSelectedTagIds}
          onManageTags={() => setDialog("manage")}
          filters={filterValues}
          onFiltersChange={setFilters}
          onClearAll={clearAll}
          allRows={allRowsQuery.data?.rows}
          onNeedAllRows={needAllRows}
          sort={sort === "createdAt" ? undefined : { field: sort, dir: order }}
          onSort={(field) => {
            const next = toSavedKeywordSort(field);
            setSearch({
              sort: next,
              order:
                next === sort
                  ? order === "desc"
                    ? "asc"
                    : "desc"
                  : next === "keyword"
                    ? "asc"
                    : "desc",
              page: undefined,
            });
          }}
          selected={selected}
          onSelect={setSelected}
          page={page}
          pageSize={pageSize}
          onPage={(next) => setSearch({ page: next })}
          onPageSize={(size) =>
            setSearch({
              size: size === 100 || size === 250 ? size : 50,
              page: undefined,
            })
          }
          exporting={exporter.exporting}
          onExport={(format) => void exporter.exportFiltered(format)}
          onImport={() => setDialog("import")}
        />
      </PageFrame>

      {dialog === "import" ? (
        <ImportKeywordsDialog
          projectId={projectId}
          onClose={() => setDialog(null)}
        />
      ) : null}
      {dialog === "delete" ? (
        <DeleteSavedKeywordsModal
          selectedCount={selectedIds.length}
          isPending={removeMutation.isPending}
          error={removeError}
          onClose={() => setDialog(null)}
          onConfirm={() => removeMutation.mutate(selectedIds)}
        />
      ) : null}
      {dialog === "tag" ? (
        <SavedKeywordsBulkTagsModal
          availableTags={tags}
          selectedRows={selectedRows}
          isPending={tagMutation.isPending}
          onClose={() => setDialog(null)}
          onApply={(input) =>
            tagMutation.mutate({ savedKeywordIds: selectedIds, ...input })
          }
        />
      ) : null}
      {dialog === "manage" ? (
        <TagManagerDialog
          tags={tags}
          busyTagIds={tagManage.busyTagIds}
          onUpdateTag={(input) => void tagManage.updateTag(input)}
          onDeleteTag={(tagId) => void handleDeleteTag(tagId)}
          onClose={() => setDialog(null)}
        />
      ) : null}
    </div>
  );
}
