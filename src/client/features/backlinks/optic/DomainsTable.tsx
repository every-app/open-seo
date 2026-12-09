import { MagnifyingGlassIcon } from "@phosphor-icons/react";
import {
  DataGrid,
  fmtInt,
  type GridColumn,
  type GridSort,
  Favicon,
} from "@/client/components/optic";
import type { ReferringDomainRow } from "../backlinksPageTypes";
import { Authority, Count, SeenDate, SpamScore } from "./cells";
import { AUTHORITY_HELP, OpenLink, SPAM_HELP } from "./shared";

function siteUrl(domain: string) {
  return /^https?:\/\//.test(domain) ? domain : `https://${domain}`;
}

/** Referring domains: every site that links here, one row each. */
export function DomainsTable({
  rows,
  sort,
  onSort,
  onLookUp,
}: {
  rows: ReferringDomainRow[];
  sort: GridSort;
  onSort: (field: string) => void;
  onLookUp: (domain: string) => void;
}) {
  const columns: GridColumn<ReferringDomainRow>[] = [
    {
      id: "domain",
      header: "Domain",
      width: "minmax(140px, 2fr)",
      sortable: true,
      cell: (row) =>
        row.domain ? (
          <span className="bl-src">
            <Favicon domain={row.domain} />
            <span className="bl-src-text" title={row.domain}>
              <b>{row.domain}</b>
            </span>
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
      id: "referringPages",
      header: "Linking pages",
      width: "124px",
      align: "end",
      sortable: true,
      hideBelow: 820,
      cell: (row) => <Count value={row.referringPages} />,
    },
    {
      id: "rank",
      header: "Domain authority",
      help: `Authority of this site. ${AUTHORITY_HELP}`,
      width: "136px",
      align: "end",
      sortable: true,
      hideBelow: 480,
      cell: (row) => <Authority value={row.rank} label="Domain authority" />,
    },
    {
      id: "spamScore",
      header: "Spam",
      help: `Spam score of this site's links, 0–100. ${SPAM_HELP}`,
      width: "72px",
      align: "end",
      sortable: true,
      hideBelow: 520,
      cell: (row) => <SpamScore value={row.spamScore} />,
    },
    {
      id: "firstSeen",
      header: "First seen",
      help: "When the crawler first found a link from this site",
      width: "104px",
      align: "end",
      sortable: true,
      hideBelow: 640,
      cell: (row) => <SeenDate value={row.firstSeen} />,
    },
    {
      id: "brokenBacklinks",
      header: "Broken links",
      help: "Links from this site that point to broken pages here",
      width: "116px",
      align: "end",
      sortable: true,
      hideBelow: 960,
      cell: (row) => (
        <Count
          value={row.brokenBacklinks}
          title={
            row.brokenPages
              ? `${fmtInt(row.brokenBacklinks)} broken links to ${fmtInt(row.brokenPages)} broken ${row.brokenPages === 1 ? "page" : "pages"}`
              : undefined
          }
        />
      ),
    },
  ];

  return (
    <DataGrid
      actionsWidth="72px"
      label="Referring domains"
      columns={columns}
      rows={rows}
      getRowId={(row) => row.domain ?? ""}
      sort={sort}
      onSort={onSort}
      rowActions={(row) =>
        row.domain ? (
          <>
            <button
              type="button"
              className="o-btn o-btn-quiet o-sm o-icon-btn"
              aria-label={`Look up links to ${row.domain}`}
              title="Look up this site's backlinks in a new tab"
              tabIndex={-1}
              onClick={() => onLookUp(row.domain ?? "")}
            >
              <MagnifyingGlassIcon aria-hidden />
            </button>
            <OpenLink url={siteUrl(row.domain)} label={`Open ${row.domain}`} />
          </>
        ) : null
      }
    />
  );
}
