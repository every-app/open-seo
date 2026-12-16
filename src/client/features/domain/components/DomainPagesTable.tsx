import type { ReactNode } from "react";
import { DataGrid, fmtInt, type GridColumn } from "@/client/components/optic";
import type {
  DomainSortMode,
  PageRow,
  SortOrder,
} from "@/client/features/domain/types";
import { toPageSortMode } from "@/client/features/domain/utils";
import { ResultUrl } from "./ResultUrl";

type Props = {
  /** Hostname, for resolving relative result URLs. */
  domain: string;
  loading?: boolean;
  rows: PageRow[];
  /** The whole site's monthly organic traffic, for each page's share. */
  siteTraffic?: number | null;
  sortMode: DomainSortMode;
  sortOrder: SortOrder;
  onSort: (sort: DomainSortMode) => void;
  rowActions?: (row: PageRow) => ReactNode;
};

/** The pages that bring a site its traffic, and how much of it each brings. */
export function DomainPagesTable({
  domain,
  loading,
  rows,
  siteTraffic,
  sortMode,
  sortOrder,
  onSort,
  rowActions,
}: Props) {
  const columns: GridColumn<PageRow>[] = [
    {
      id: "page",
      header: "Page",
      // The path stops growing, so wide screens leave no gap before Traffic.
      width: "minmax(140px, 640px)",
      cell: (row) => (
        <ResultUrl
          value={row.page}
          label={row.relativePath ?? row.page}
          domain={domain}
        />
      ),
    },
    {
      id: "traffic",
      header: "Traffic",
      width: "88px",
      align: "end",
      sortable: true,
      help: "Estimated organic visits a month to this page",
      cell: (row) =>
        row.organicTraffic == null ? (
          <span className="o-nil">–</span>
        ) : (
          fmtInt(Math.round(row.organicTraffic))
        ),
    },
    ...(siteTraffic
      ? [
          {
            id: "share",
            header: "Share",
            width: "80px",
            align: "end" as const,
            help: "The page's share of the site's estimated organic traffic",
            hideBelow: 520,
            cell: (row: PageRow) => (
              <span className="o-dom-pct">
                {share(row.organicTraffic, siteTraffic)}
              </span>
            ),
          },
        ]
      : []),
    {
      id: "keywords",
      header: "Keywords",
      width: "96px",
      align: "end",
      sortable: true,
      cell: (row) =>
        row.keywords == null ? (
          <span className="o-nil">–</span>
        ) : (
          fmtInt(row.keywords)
        ),
    },
  ];

  return (
    <DataGrid
      loading={loading ? 10 : false}
      virtualize
      label="Top pages"
      columns={columns}
      rows={rows}
      getRowId={(row) => row.page}
      sort={{ field: toPageSortMode(sortMode), dir: sortOrder }}
      // Pages sort by traffic or by keywords, which the URL stores as volume.
      onSort={(field) => onSort(field === "keywords" ? "volume" : "traffic")}
      rowActions={rowActions}
      // The actions take what's left, keeping their button at the far end.
      actionsWidth="minmax(48px, 1fr)"
    />
  );
}

function share(traffic: number | null, siteTraffic: number) {
  if (traffic == null) return "–";
  const percent = Math.min(100, (traffic / siteTraffic) * 100);
  if (percent < 0.1) return "<0.1%";
  return `${percent >= 10 ? Math.round(percent) : percent.toFixed(1)}%`;
}
