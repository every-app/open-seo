import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import {
  WarningIcon,
  BookmarkSimpleIcon,
  ArrowClockwiseIcon,
  MagnifyingGlassMinusIcon,
  UploadSimpleIcon,
} from "@phosphor-icons/react";
import {
  ExportMenu,
  fmtInt,
  Pager,
  Seg,
  SectionMessage,
  Spinner,
  type GridSort,
} from "@/client/components/optic";
import { useMoney } from "@/client/lib/useMoney";
import type { SavedKeywordRow, SavedKeywordTagSummary } from "@/types/keywords";
import { SavedKeywordsFilters } from "./SavedKeywordsFilters";
import { SavedKeywordsTable } from "./SavedKeywordsTable";
import { SavedKeywordsTagRail } from "./SavedKeywordsTagRail";
import {
  activeGroups,
  compileSavedKeywordsFilters,
  groupSummary,
  matchesSavedKeywordFilters,
  withoutGroup,
  type SavedKeywordsFilterValues,
} from "./savedKeywordsFilterTypes";
import { SAVED_KEYWORD_PAGE_SIZES } from "./savedKeywordsUtils";
import type { SavedKeywordsExportFormat } from "./useSavedKeywordsExport";

const GHOST_WIDTHS = [62, 48, 70, 40, 56, 66, 44, 58, 50, 64];

/** Below this panel width the table drops its hover actions. */
const COMPACT_WIDTH = 640;

type Props = {
  projectId: string;
  /** The current page of keywords. */
  rows: SavedKeywordRow[];
  /** Keywords the filters and tags show, across pages. */
  shown: number;
  /** Every saved keyword in the project; null until known. */
  total: number | null;
  /** The first page has arrived (it may be an older one while refetching). */
  hasData: boolean;
  fetching: boolean;
  loadError: { message: string; retry: () => void; retrying: boolean } | null;
  tags: SavedKeywordTagSummary[];
  selectedTagIds: string[];
  onTagsChange: (tagIds: string[]) => void;
  onManageTags: () => void;
  filters: SavedKeywordsFilterValues;
  onFiltersChange: (values: SavedKeywordsFilterValues) => void;
  /** Clears the filters and the tags at once. */
  onClearAll: () => void;
  /** Every saved keyword, loaded on demand for the filter sheet's counts. */
  allRows: SavedKeywordRow[] | undefined;
  onNeedAllRows: () => void;
  sort: GridSort | undefined;
  onSort: (field: string) => void;
  selected: Set<string>;
  onSelect: (next: Set<string>) => void;
  page: number;
  pageSize: number;
  onPage: (page: number) => void;
  onPageSize: (size: number) => void;
  exporting: boolean;
  onExport: (format: SavedKeywordsExportFormat) => void;
  onImport: () => void;
};

/** The saved keywords: tags, filters, the table, and its pages. */
export function SavedKeywordsPanel(props: Props) {
  const panelRef = useRef<HTMLElement>(null);
  const [width, setWidth] = useState(1200);
  useLayoutEffect(() => {
    const el = panelRef.current;
    if (!el) return;
    const resize = new ResizeObserver(([entry]) =>
      setWidth(entry.contentRect.width),
    );
    resize.observe(el);
    return () => resize.disconnect();
  }, []);

  const { hasData, loadError, total, shown, rows } = props;
  const loading = !hasData && !loadError;
  const filtered =
    props.selectedTagIds.length > 0 || activeGroups(props.filters).length > 0;
  const empty = hasData && total === 0;

  if (empty) {
    return (
      <section className="o-panel o-thick o-cast o-sk-panel">
        <SectionMessage
          icon={BookmarkSimpleIcon}
          title="No saved keywords yet"
          actions={
            <>
              <Link
                to="/p/$projectId/keywords"
                params={{ projectId: props.projectId }}
                className="o-btn o-btn-primary o-sm"
              >
                Open Keyword Research
              </Link>
              <button
                type="button"
                className="o-btn o-btn-secondary o-sm"
                onClick={props.onImport}
              >
                <UploadSimpleIcon aria-hidden />
                Import keywords
              </button>
            </>
          }
        >
          Save keywords from Keyword Research to tag them, compare their numbers
          and export them here. Or import a list you already have.
        </SectionMessage>
      </section>
    );
  }

  const range = {
    start: (props.page - 1) * props.pageSize + 1,
    end: Math.min(props.page * props.pageSize, shown),
    pageCount: Math.max(1, Math.ceil(shown / props.pageSize)),
  };

  return (
    <section
      ref={panelRef}
      className="o-panel o-results o-thick o-cast o-sk-panel"
      aria-labelledby="sk-title"
      aria-busy={props.fetching}
      data-compact={width < COMPACT_WIDTH ? "" : undefined}
    >
      <header className="o-res-head">
        <h2 className="o-panel-title" id="sk-title">
          Keywords
          {hasData ? (
            <span className="o-count">
              {filtered && total != null
                ? `${fmtInt(shown)} of ${fmtInt(total)}`
                : fmtInt(shown)}
            </span>
          ) : null}
        </h2>
        {hasData ? (
          <SavedKeywordsFilters
            values={props.filters}
            onApply={props.onFiltersChange}
            rows={baseRows(props.allRows, props.selectedTagIds)}
            onOpen={props.onNeedAllRows}
          />
        ) : null}
        <span className="o-grow" />
        {hasData ? (
          <ExportMenu
            disabled={shown === 0 || props.exporting}
            label={`Export ${fmtInt(shown)} ${filtered ? "filtered " : ""}${shown === 1 ? "keyword" : "keywords"}`}
            onExport={props.onExport}
          />
        ) : null}
      </header>
      {hasData && props.tags.length > 0 ? (
        <SavedKeywordsTagRail
          tags={props.tags}
          selectedIds={props.selectedTagIds}
          total={total}
          onChange={props.onTagsChange}
          onManage={props.onManageTags}
        />
      ) : null}
      {loading ? (
        <LoadingRows />
      ) : loadError && !hasData ? (
        <SectionMessage
          icon={WarningIcon}
          tone="bad"
          title="Saved keywords didn't load"
          divider
          actions={<RetryButton error={loadError} />}
        >
          {loadError.message}
        </SectionMessage>
      ) : (
        <>
          {loadError ? (
            <div className="o-error-strip o-sk-strip" role="alert">
              <WarningIcon aria-hidden />
              <span>{loadError.message}</span>
              <RetryButton error={loadError} />
            </div>
          ) : null}
          {shown === 0 ? (
            <NoMatches {...props} />
          ) : (
            <>
              <SavedKeywordsTable
                projectId={props.projectId}
                rows={rows}
                sort={props.sort}
                onSort={props.onSort}
                selected={props.selected}
                onSelect={props.onSelect}
                selectedTagIds={props.selectedTagIds}
                onToggleTag={(tagId) =>
                  props.onTagsChange(
                    props.selectedTagIds.includes(tagId)
                      ? props.selectedTagIds.filter((id) => id !== tagId)
                      : [...props.selectedTagIds, tagId],
                  )
                }
                showTags={props.tags.length > 0}
                compact={width < COMPACT_WIDTH}
              />
              <footer className="o-res-foot">
                <span className="o-tnum">
                  {range.pageCount > 1
                    ? `${fmtInt(range.start)}–${fmtInt(range.end)} of ${fmtInt(shown)} keywords`
                    : `${fmtInt(shown)} ${shown === 1 ? "keyword" : "keywords"}`}
                </span>
                <div className="o-right">
                  {shown > SAVED_KEYWORD_PAGE_SIZES[0] ? (
                    <>
                      <span>Rows</span>
                      <Seg
                        size="sm"
                        label="Rows per page"
                        value={props.pageSize}
                        onChange={(size) => {
                          toPanelTop(panelRef.current);
                          props.onPageSize(size);
                        }}
                        options={SAVED_KEYWORD_PAGE_SIZES.map((size) => ({
                          value: size,
                          label: String(size),
                        }))}
                      />
                    </>
                  ) : null}
                  <Pager
                    page={props.page}
                    pageCount={range.pageCount}
                    onPage={(next) => {
                      toPanelTop(panelRef.current);
                      props.onPage(next);
                    }}
                  />
                </div>
              </footer>
            </>
          )}
        </>
      )}
    </section>
  );
}

/**
 * A new page starts at its first row: when the pager is clicked at the bottom
 * of a long page, bring the panel's top back into view.
 */
function toPanelTop(panel: HTMLElement | null) {
  if (panel && panel.getBoundingClientRect().top < 0) {
    panel.scrollIntoView({ block: "start", behavior: "instant" });
  }
}

/** Every saved keyword in the chosen tags: what the filter sheet narrows. */
function baseRows(
  allRows: SavedKeywordRow[] | undefined,
  tagIds: string[],
): SavedKeywordRow[] | undefined {
  if (!allRows || tagIds.length === 0) return allRows;
  return allRows.filter((row) => matchesSavedKeywordFilters(row, {}, tagIds));
}

function RetryButton({ error }: { error: NonNullable<Props["loadError"]> }) {
  return (
    <button
      type="button"
      className="o-btn o-btn-secondary o-sm"
      disabled={error.retrying}
      onClick={error.retry}
    >
      {error.retrying ? (
        <Spinner size="xs" />
      ) : (
        <ArrowClockwiseIcon aria-hidden />
      )}
      Try again
    </button>
  );
}

function LoadingRows() {
  return (
    <div className="o-tbl o-skeleton o-sk-skeleton" aria-hidden>
      {GHOST_WIDTHS.map((width, index) => (
        <div key={index} className="o-row">
          <span className="o-cell o-cb">
            <span className="o-ghost" style={{ width: 16, height: 16 }} />
          </span>
          <span className="o-cell">
            <span className="o-ghost" style={{ width: `${width}%` }} />
          </span>
          <span className="o-cell">
            <span
              className="o-ghost"
              style={{ width: 52, marginLeft: "auto" }}
            />
          </span>
          <span className="o-cell">
            <span
              className="o-ghost"
              style={{ width: 64, marginLeft: "auto" }}
            />
          </span>
          <span className="o-cell">
            <span className="o-ghost" style={{ width: 88 }} />
          </span>
        </div>
      ))}
    </div>
  );
}

/**
 * Filters that show nothing: name the one filter whose removal brings back the
 * most keywords, once every saved keyword has loaded to count with.
 */
function NoMatches(props: Props) {
  const {
    allRows,
    filters,
    selectedTagIds,
    tags,
    onNeedAllRows,
    onFiltersChange,
    onTagsChange,
  } = props;
  useEffect(onNeedAllRows, [onNeedAllRows]);
  const money = useMoney();
  const best = useMemo(() => {
    if (!allRows) return null;
    const count = (values: SavedKeywordsFilterValues, tagIds: string[]) => {
      const compiled = compileSavedKeywordsFilters(values, money);
      return allRows.filter((row) =>
        matchesSavedKeywordFilters(row, compiled, tagIds),
      ).length;
    };
    let found: { label: string; gain: number; remove: () => void } | null =
      null;
    for (const group of activeGroups(filters)) {
      const next = withoutGroup(filters, group);
      const gain = count(next, selectedTagIds);
      if (gain > 0 && (!found || gain > found.gain)) {
        const [name, value] = groupSummary(group, filters, money);
        found = {
          label: `${name} ${value}`,
          gain,
          remove: () => onFiltersChange(next),
        };
      }
    }
    if (selectedTagIds.length > 0) {
      const gain = count(filters, []);
      if (gain > 0 && (!found || gain > found.gain)) {
        const names = tags
          .filter((tag) => selectedTagIds.includes(tag.id))
          .map((tag) => tag.name);
        found = {
          label:
            names.length === 1 ? `the “${names[0]}” tag` : "the tag filter",
          gain,
          remove: () => onTagsChange([]),
        };
      }
    }
    return found;
  }, [
    allRows,
    filters,
    money,
    selectedTagIds,
    tags,
    onFiltersChange,
    onTagsChange,
  ]);

  return (
    <SectionMessage
      icon={MagnifyingGlassMinusIcon}
      title="No keywords match these filters"
      divider
      actions={
        <>
          {best ? (
            <button
              type="button"
              className="o-btn o-btn-secondary o-sm"
              onClick={best.remove}
            >
              Remove {best.label}
            </button>
          ) : null}
          <button
            type="button"
            className="o-btn o-btn-quiet o-sm"
            onClick={props.onClearAll}
          >
            Clear all filters
          </button>
        </>
      }
    >
      {best
        ? `Removing ${best.label} brings back ${fmtInt(best.gain)} ${best.gain === 1 ? "keyword" : "keywords"}.`
        : "Try a wider range, fewer words, or another tag."}
    </SectionMessage>
  );
}
