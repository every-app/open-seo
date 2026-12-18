import { sort as sortArray } from "remeda";
import { ArrowSquareOutIcon, StarIcon } from "@phosphor-icons/react";
import {
  DataGrid,
  Difficulty,
  fmtCompact,
  type GridColumn,
  type GridSort,
} from "@/client/components/optic";
import { cpcHelp, formatUsd, type Money } from "@/client/lib/money";
import { googleSerpUrl } from "@/shared/google-serp-url";
import type {
  RankReportConfig,
  RankTrackingRow,
} from "@/types/schemas/rank-tracking";
import type { RankTrackingDetailSearch } from "@/types/schemas/rank-tracking-search";
import { FEATURE_SHORT_LABELS } from "../RankTrackingTableParts";
import { ChangeValue, PositionValue, RankingUrl, SerpTags } from "./cells";
import type { Device } from "./positions";

export type SortField = NonNullable<RankTrackingDetailSearch["sort"]>;

/** The grid's column id for a URL sort field: both device positions are one column. */
export function sortColumn(field: SortField) {
  return field === "desktopPosition" || field === "mobilePosition"
    ? "position"
    : field;
}

function compareNullable(
  a: number | null,
  b: number | null,
  dir: "asc" | "desc",
) {
  // Missing values sort last either way: "no data" is never the best or worst.
  if (a === null && b === null) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  return dir === "asc" ? a - b : b - a;
}

/** Pinned keywords first, then the chosen sort. */
export function sortRows(
  rows: RankTrackingRow[],
  field: SortField,
  dir: "asc" | "desc",
): RankTrackingRow[] {
  const collator = new Intl.Collator("en", { numeric: true });
  const value = (row: RankTrackingRow): number | null => {
    switch (field) {
      case "desktopPosition":
        return row.desktop.position;
      case "mobilePosition":
        return row.mobile.position;
      case "volume":
        return row.searchVolume;
      case "kd":
        return row.keywordDifficulty;
      case "cpc":
        return row.cpc;
      default:
        return null;
    }
  };
  return sortArray(rows, (a, b) => {
    if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
    if (field === "keyword") {
      const order = collator.compare(a.keyword, b.keyword);
      return dir === "asc" ? order : -order;
    }
    return compareNullable(value(a), value(b), dir);
  });
}

export function KeywordTable({
  rows,
  money,
  config,
  device,
  since,
  sort,
  onSort,
  selected,
  onSelect,
  currentId,
  onOpen,
  onSetPinned,
}: {
  money: Money;
  rows: RankTrackingRow[];
  config: RankReportConfig;
  device: Device;
  since: string;
  sort: GridSort;
  onSort: (column: string) => void;
  selected?: Set<string>;
  onSelect?: (next: Set<string>) => void;
  currentId?: string | null;
  onOpen?: (row: RankTrackingRow) => void;
  onSetPinned?: (vars: { trackingKeywordId: string; pinned: boolean }) => void;
}) {
  // An empty column adds nothing: show SERP features only when some row has one.
  const anyFeatures = rows.some((row) =>
    row[device].serpFeatures.some((feature) => feature in FEATURE_SHORT_LABELS),
  );
  const local = Boolean(config.locationName);

  const columns: GridColumn<RankTrackingRow>[] = [
    {
      id: "keyword",
      header: "Keyword",
      width: "minmax(0, 1.3fr)",
      sortable: true,
      cell: (row) => (
        <span className="rt-kw">
          <span className="rt-kw-text" title={row.keyword}>
            {row.keyword}
          </span>
          {row.matchCase ? (
            <span
              className="rt-case"
              title="Tracked exactly as typed, not lowercased"
            >
              Aa
            </span>
          ) : null}
          {onSetPinned && (
            <button
              type="button"
              className="rt-pin"
              aria-pressed={row.pinned}
              aria-label={
                row.pinned
                  ? `Unpin ${row.keyword}`
                  : `Pin ${row.keyword} to the top`
              }
              title={
                row.pinned
                  ? "Pinned to the top. Click to unpin"
                  : "Pin to the top"
              }
              onClick={(event) => {
                event.stopPropagation();
                onSetPinned({
                  trackingKeywordId: row.trackingKeywordId,
                  pinned: !row.pinned,
                });
              }}
            >
              <StarIcon aria-hidden />
            </button>
          )}
        </span>
      ),
    },
    {
      id: "position",
      header: "Position",
      width: "128px",
      align: "end",
      sortable: true,
      help: "Google position on the latest check.",
      cell: (row) => (
        <>
          <PositionValue result={row[device]} />
          <span className="rt-inline-change">
            <ChangeValue result={row[device]} since={since} />
          </span>
        </>
      ),
    },
    {
      id: "change",
      header: "Change",
      width: "84px",
      hideBelow: 480,
      align: "end",
      help: `Places gained or lost since ${since}`,
      cell: (row) => <ChangeValue result={row[device]} since={since} />,
    },
    {
      id: "url",
      header: "Ranking page",
      width: "minmax(160px, 1fr)",
      hideBelow: 760,
      cell: (row) => (
        <RankingUrl url={row[device].rankingUrl} domain={config.domain} />
      ),
    },
    {
      id: "volume",
      header: local ? "Local volume" : "Volume",
      width: local ? "112px" : "92px",
      align: "end",
      sortable: true,
      hideBelow: 560,
      help: local
        ? "Estimated monthly searches in the tracked city, from Google Ads"
        : "Estimated monthly searches, from Google Ads",
      cell: (row) =>
        row.searchVolume == null ? (
          <span className="o-nil">–</span>
        ) : (
          fmtCompact(row.searchVolume)
        ),
    },
    {
      id: "kd",
      header: "Difficulty",
      width: "104px",
      align: "end",
      sortable: true,
      hideBelow: 900,
      help: "Organic ranking difficulty, 0–100.",
      cell: (row) => <Difficulty value={row.keywordDifficulty} />,
    },
    {
      id: "cpc",
      header: "CPC",
      width: "76px",
      align: "end",
      sortable: true,
      hideBelow: 1000,
      help: cpcHelp(money),
      cell: (row) =>
        row.cpc == null ? (
          <span className="o-nil">–</span>
        ) : (
          formatUsd(row.cpc, money)
        ),
    },
    ...(anyFeatures
      ? [
          {
            id: "serp",
            header: "SERP features",
            width: "minmax(112px, 0.7fr)",
            hideBelow: 1180,
            help: "Special results on the page, like an AI Overview or People Also Ask",
            cell: (row: RankTrackingRow) => (
              <SerpTags features={row[device].serpFeatures} />
            ),
          },
        ]
      : []),
  ];

  return (
    <DataGrid
      virtualize
      label="Tracked keywords"
      columns={columns}
      rows={rows}
      getRowId={(row) => row.trackingKeywordId}
      sort={sort}
      onSort={onSort}
      selection={
        selected && onSelect ? { selected, onChange: onSelect } : undefined
      }
      currentRowId={currentId}
      onRowOpen={onOpen}
      actionsWidth="48px"
      rowActions={
        onOpen &&
        ((row) => (
          <a
            className="o-btn o-btn-quiet o-sm o-icon-btn"
            href={googleSerpUrl(row.keyword, {
              locationCode: config.locationCode,
              languageCode: config.languageCode,
              locationName: config.locationName ?? undefined,
            })}
            target="_blank"
            rel="noopener noreferrer"
            tabIndex={-1}
            aria-label={`Search ${row.keyword} on Google`}
            title="Search on Google with this tracker's country, city and language"
          >
            <ArrowSquareOutIcon aria-hidden />
          </a>
        ))
      }
    />
  );
}
