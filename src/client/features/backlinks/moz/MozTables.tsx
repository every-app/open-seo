import { useState } from "react";
import {
  DataGrid,
  Favicon,
  type GridColumn,
  type GridSort,
} from "@/client/components/optic";
import { MOZ_HIGH_SPAM } from "@/shared/dataProviders";
import type {
  MozLinkingDomainRow,
  MozTopPageRow,
} from "@/server/features/backlinks/services/mozBacklinksSchema";
import {
  Authority,
  Count,
  PageText,
  LinkSource,
  SeenDate,
} from "../optic/cells";
import { LookUpButton, OpenLink, PageActions } from "../optic/shared";
import { sourceHost, type MozLinkListRow } from "./mozLinkRows";
import { MOZ_DA_HELP, MOZ_PA_HELP, MOZ_SPAM_HELP } from "./MozOverviewPanel";

export { MOZ_HIGH_SPAM };

/** Moz Spam Score, a percentage; high risk shows in amber. */
function MozSpam({ value }: { value: number | null }) {
  if (value == null)
    return (
      <span className="o-nil" title="No Spam Score available for this site">
        –
      </span>
    );
  const high = value >= MOZ_HIGH_SPAM;
  return (
    <span
      className={high ? "bl-spam o-tnum" : "o-tnum"}
      title={high ? "High spam risk" : undefined}
    >
      {Math.round(value)}%
    </span>
  );
}

type DisplayLink = MozLinkListRow & { child?: boolean };

/** The other pages in a group are already loaded. Opening a row is local. */
export function MozLinksTable({
  rows,
  showLostDate,
  loading,
  targetHost,
  sort,
  onSort,
  onLookUp,
}: {
  rows: MozLinkListRow[];
  showLostDate: boolean;
  targetHost: string;
  loading: boolean;
  sort: GridSort;
  onSort: (field: string) => void;
  onLookUp: (domain: string) => void;
}) {
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const toggle = (row: DisplayLink) => {
    if (!row.otherLinks?.length) return;
    const domain = sourceHost(row);
    setExpanded((current) => {
      const next = new Set(current);
      if (next.has(domain)) next.delete(domain);
      else next.add(domain);
      return next;
    });
  };
  const displayRows: DisplayLink[] = rows.flatMap((row) =>
    row.otherLinks?.length && expanded.has(sourceHost(row))
      ? [row, ...row.otherLinks.map((link) => ({ ...link, child: true }))]
      : [row],
  );
  const columns: GridColumn<DisplayLink>[] = [
    {
      id: "source",
      header: "Linking page",
      // As in the DataForSEO links table: phones narrow it (backlinks.css).
      width: "minmax(var(--bl-site-min, 220px), 2.4fr)",
      cell: (row) => (
        <LinkSource
          domain={sourceHost(row)}
          url={row.sourceUrl}
          child={!!row.child}
          expanded={expanded.has(sourceHost(row))}
          onToggle={row.otherLinks?.length ? () => toggle(row) : undefined}
          loadedOnly
          lost={!!row.lostAt}
        />
      ),
    },
    {
      id: "anchor",
      header: "Anchor text",
      width: "minmax(120px, 1.2fr)",
      cell: (row) =>
        row.anchorText ? (
          <span className="bl-anchor">
            <span className="bl-anchor-text" title={row.anchorText}>
              {row.anchorText}
            </span>
          </span>
        ) : (
          <span className="o-nil">No anchor text</span>
        ),
    },
    {
      id: "target",
      header: "Links to",
      width: "minmax(90px, 0.9fr)",
      cell: (row) => (
        <span className="bl-target" title={row.targetUrl}>
          <PageText url={row.targetUrl} targetHost={targetHost} />
        </span>
      ),
    },
    {
      id: "follow",
      header: "Follow",
      help: "Follow links pass authority to the page. Nofollow links ask search engines not to.",
      width: "96px",
      cell: (row) =>
        row.nofollow ? (
          <span className="bl-nofollow">Nofollow</span>
        ) : (
          <span>{row.redirect ? "Redirect" : "Follow"}</span>
        ),
    },
    {
      id: "domainAuthority",
      header: "Domain authority",
      help: `Of the linking site. ${MOZ_DA_HELP}`,
      width: "136px",
      align: "end",
      sortable: true,
      cell: (row) => (
        <Authority value={row.sourceDomainAuthority} label="Domain authority" />
      ),
    },
    {
      id: "pageAuthority",
      header: "Page authority",
      help: `Of the linking page. ${MOZ_PA_HELP}`,
      width: "124px",
      align: "end",
      sortable: true,
      cell: (row) => (
        <Authority value={row.sourcePageAuthority} label="Page authority" />
      ),
    },
    {
      id: "spamScore",
      header: "Spam",
      help: `Of the linking site. ${MOZ_SPAM_HELP}`,
      width: "72px",
      align: "end",
      sortable: true,
      cell: (row) => <MozSpam value={row.sourceSpamScore} />,
    },
    {
      id: "firstSeen",
      header: "First seen",
      help: "When a crawl first detected this link. Sorting by date is unavailable.",
      width: "104px",
      align: "end",
      cell: (row) => (
        <SeenDate
          value={row.firstSeen}
          title={
            row.lostAt
              ? `Last seen ${row.lastSeen ?? "–"}, gone by ${row.lostAt}`
              : row.lastSeen
                ? `Last seen ${row.lastSeen}`
                : undefined
          }
        />
      ),
    },
  ];

  if (showLostDate) {
    columns.push({
      id: "lostAt",
      header: "Lost",
      help: "When the crawler first noticed the link was missing. This can be weeks or months after removal.",
      width: "104px",
      align: "end",
      cell: (row) => <SeenDate value={row.lostAt} />,
    });
  }

  return (
    <DataGrid
      loading={loading ? 10 : false}
      virtualize
      scrollX
      label="Links"
      actionsWidth="72px"
      columns={columns}
      rows={displayRows}
      isChildRow={(row) => !!row.child}
      onRowOpen={
        rows.some((row) => row.otherLinks?.length) ? toggle : undefined
      }
      getRowId={(row) => `${row.sourceUrl} ${row.targetUrl} ${row.anchorText}`}
      sort={sort}
      onSort={onSort}
      rowActions={(row) => (
        <>
          {row.child ? null : (
            <LookUpButton domain={sourceHost(row)} onLookUp={onLookUp} />
          )}
          <OpenLink url={row.sourceUrl} label="Open the linking page" />
        </>
      )}
    />
  );
}

/** Moz linking domains: one row per root domain that links here. */
export function MozDomainsTable({
  rows,
  loading,
  sort,
  onSort,
  onLookUp,
}: {
  rows: MozLinkingDomainRow[];
  loading: boolean;
  sort: GridSort;
  onSort: (field: string) => void;
  onLookUp: (domain: string) => void;
}) {
  const columns: GridColumn<MozLinkingDomainRow>[] = [
    {
      id: "domain",
      header: "Domain",
      width: "minmax(140px, 2fr)",
      cell: (row) => (
        <span className="bl-src">
          <Favicon domain={row.domain} />
          <span className="bl-src-text" title={row.domain}>
            <b>{row.domain}</b>
          </span>
        </span>
      ),
    },
    {
      id: "linkingPages",
      header: "Linking pages",
      help: "Pages on this site that link here, including lost ones",
      width: "124px",
      align: "end",
      cell: (row) => <Count value={row.linkingPages} />,
    },
    {
      id: "domainAuthority",
      header: "Domain authority",
      help: MOZ_DA_HELP,
      width: "136px",
      align: "end",
      sortable: true,
      cell: (row) => (
        <Authority value={row.domainAuthority} label="Domain authority" />
      ),
    },
    {
      id: "spamScore",
      header: "Spam",
      help: MOZ_SPAM_HELP,
      width: "72px",
      align: "end",
      sortable: true,
      cell: (row) => <MozSpam value={row.spamScore} />,
    },
    {
      id: "lostPages",
      header: "Lost pages",
      help: "How many of those pages no longer link here.",
      width: "116px",
      align: "end",
      cell: (row) => <Count value={row.lostPages} />,
    },
  ];

  return (
    <DataGrid
      loading={loading ? 10 : false}
      virtualize
      scrollX
      actionsWidth="72px"
      label="Referring domains"
      columns={columns}
      rows={rows}
      getRowId={(row) => row.domain}
      sort={sort}
      onSort={onSort}
      rowActions={(row) => (
        <>
          <LookUpButton domain={row.domain} onLookUp={onLookUp} />
          <OpenLink
            url={`https://${row.domain}`}
            label={`Open ${row.domain}`}
          />
        </>
      )}
    />
  );
}

/** Moz top pages: the site's pages that earn the most links. */
export function MozPagesTable({
  rows,
  loading,
  targetHost,
  sort,
  onSort,
}: {
  rows: MozTopPageRow[];
  targetHost: string;
  loading: boolean;
  sort: GridSort;
  onSort: (field: string) => void;
}) {
  const columns: GridColumn<MozTopPageRow>[] = [
    {
      id: "page",
      header: "Page",
      width: "minmax(160px, 3fr)",
      cell: (row) => (
        <span className="bl-page" title={row.title ?? row.page}>
          <PageText url={row.page} targetHost={targetHost} />
        </span>
      ),
    },
    {
      id: "externalLinks",
      header: "Linking pages",
      help: "External pages that link to this page.",
      width: "124px",
      align: "end",
      sortable: true,
      cell: (row) => <Count value={row.externalLinks} />,
    },
    {
      id: "linkingDomains",
      header: "Referring domains",
      width: "148px",
      align: "end",
      sortable: true,
      cell: (row) => <Count value={row.linkingDomains} />,
    },
    {
      id: "pageAuthority",
      header: "Page authority",
      help: MOZ_PA_HELP,
      width: "136px",
      align: "end",
      sortable: true,
      cell: (row) => (
        <Authority value={row.pageAuthority} label="Page authority" />
      ),
    },
    {
      id: "httpCode",
      header: "Status",
      help: "The HTTP status returned on the last crawl.",
      width: "116px",
      align: "end",
      cell: (row) =>
        row.httpCode == null ? (
          <span className="o-nil">–</span>
        ) : (
          <span className={row.httpCode >= 400 ? "bl-spam o-tnum" : "o-tnum"}>
            {row.httpCode}
          </span>
        ),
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
      getRowId={(row) => row.page}
      sort={sort}
      onSort={onSort}
      rowActions={(row) => <PageActions page={row.page} />}
    />
  );
}
