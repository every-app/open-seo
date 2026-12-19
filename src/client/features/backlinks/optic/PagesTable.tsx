import { CopyIcon } from "@phosphor-icons/react";
import {
  copyLines,
  DataGrid,
  type GridColumn,
  type GridSort,
} from "@/client/components/optic";
import type { TopPageRow } from "../backlinksPageTypes";
import { Authority, Count, PageText } from "./cells";
import { AUTHORITY_HELP, OpenLink } from "./shared";

/** Top pages: the pages on the looked-up site that earn the most links. */
export function PagesTable({
  loading,
  rows,
  targetHost,
  sort,
  onSort,
}: {
  rows: TopPageRow[];
  targetHost: string;
  loading?: boolean;
  sort: GridSort;
  onSort: (field: string) => void;
}) {
  const columns: GridColumn<TopPageRow>[] = [
    {
      id: "page",
      header: "Page",
      width: "minmax(160px, 3fr)",
      cell: (row) =>
        row.page ? (
          <span className="bl-page" title={row.page}>
            <PageText url={row.page} targetHost={targetHost} />
          </span>
        ) : (
          <span className="o-nil">–</span>
        ),
    },
    {
      id: "backlinks",
      header: "Backlinks",
      width: "108px",
      align: "end",
      sortable: true,
      cell: (row) => <Count value={row.backlinks} />,
    },
    {
      id: "referringDomains",
      header: "Referring domains",
      width: "148px",
      align: "end",
      sortable: true,
      cell: (row) => <Count value={row.referringDomains} />,
    },
    {
      id: "rank",
      header: "Page authority",
      help: `Authority of this page. ${AUTHORITY_HELP}`,
      width: "136px",
      align: "end",
      sortable: true,
      cell: (row) => <Authority value={row.rank} label="Page authority" />,
    },
    {
      id: "brokenBacklinks",
      header: "Broken links",
      help: "Links pointing to this page while it's broken",
      width: "116px",
      align: "end",
      sortable: true,
      cell: (row) => <Count value={row.brokenBacklinks} />,
    },
  ];

  return (
    <DataGrid
      loading={loading ? 10 : false}
      virtualize
      scrollX
      actionsWidth="72px"
      label="Top pages"
      columns={columns}
      rows={rows}
      getRowId={(row) => row.page ?? ""}
      sort={sort}
      onSort={onSort}
      rowActions={(row) =>
        row.page ? (
          <>
            <button
              type="button"
              className="o-btn o-btn-quiet o-sm o-icon-btn"
              aria-label="Copy URL"
              title="Copy URL"
              tabIndex={-1}
              onClick={() =>
                void copyLines([row.page ?? ""], { one: "URL", many: "URLs" })
              }
            >
              <CopyIcon aria-hidden />
            </button>
            <OpenLink url={row.page} label="Open this page" />
          </>
        ) : null
      }
    />
  );
}
