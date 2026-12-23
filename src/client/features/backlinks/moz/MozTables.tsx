import { MagnifyingGlassIcon } from "@phosphor-icons/react";
import {
  DataGrid,
  Favicon,
  type GridColumn,
  type GridSort,
} from "@/client/components/optic";
import type {
  MozLinkingDomainRow,
  MozTopPageRow,
} from "@/server/features/backlinks/services/mozBacklinksSchema";
import { Authority, Count, PageText, PathText, SeenDate } from "../optic/cells";
import { OpenLink } from "../optic/shared";
import { sourceHost, type MozLinkListRow } from "./mozLinkRows";
import { MOZ_DA_HELP, MOZ_PA_HELP, MOZ_SPAM_HELP } from "./MozOverviewPanel";

/** Moz rates a Spam Score of 61% and up as high risk. */
export const MOZ_HIGH_SPAM = 61;

/** Moz Spam Score, a percentage; high risk shows in amber. */
function MozSpam({ value }: { value: number | null }) {
  if (value == null)
    return (
      <span className="o-nil" title="Moz has no Spam Score for this site">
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

/** An abbreviated column header; screen readers hear the full name. */
function ShortHeader({ short, full }: { short: string; full: string }) {
  return (
    <>
      <span aria-hidden>{short}</span>
      <span className="o-sr">{full}</span>
    </>
  );
}

function LookUpButton({
  domain,
  onLookUp,
}: {
  domain: string;
  onLookUp: (domain: string) => void;
}) {
  return (
    <button
      type="button"
      className="o-btn o-btn-quiet o-sm o-icon-btn"
      aria-label={`Look up links to ${domain}`}
      title="Look up this site's backlinks in a new tab"
      tabIndex={-1}
      onClick={() => onLookUp(domain)}
    >
      <MagnifyingGlassIcon aria-hidden />
    </button>
  );
}

/** Moz links, strongest linking sites first by default. */
export function MozLinksTable({
  rows,
  targetHost,
  sort,
  onSort,
  onLookUp,
}: {
  rows: MozLinkListRow[];
  targetHost: string;
  sort: GridSort;
  onSort: (field: string) => void;
  onLookUp: (domain: string) => void;
}) {
  const columns: GridColumn<MozLinkListRow>[] = [
    {
      id: "source",
      header: "Linking page",
      // As in the DataForSEO links table: phones narrow it (backlinks.css).
      width: "minmax(var(--bl-site-min, 220px), 2.4fr)",
      // The linking host, not Moz's root domain: each blog on a platform
      // (name.substack.com) is its own site.
      cell: (row) => (
        <span className="bl-src">
          <Favicon domain={sourceHost(row)} />
          <span className="bl-src-text" title={row.sourceUrl}>
            <b>{sourceHost(row)}</b>
            <span className="bl-path">
              <PathText url={row.sourceUrl} />
            </span>
          </span>
          {row.siteLinks != null && row.siteLinks > 1 ? (
            <span
              className="bl-times"
              title={`${row.siteLinks} of the loaded links come from this site. Show all links to see each one.`}
            >
              {row.siteLinks} links
            </span>
          ) : null}
          {row.lostAt ? (
            <span className="bl-flag bl-flag-bad">Lost</span>
          ) : null}
        </span>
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
      // Short headers keep "Last seen" on screen at 1440 without a scroll.
      header: <ShortHeader short="DA" full="Domain Authority" />,
      help: `Of the linking site. ${MOZ_DA_HELP}`,
      width: "88px",
      align: "end",
      sortable: true,
      cell: (row) => (
        <Authority value={row.sourceDomainAuthority} label="Domain Authority" />
      ),
    },
    {
      id: "pageAuthority",
      header: <ShortHeader short="PA" full="Page Authority" />,
      help: `Of the linking page. ${MOZ_PA_HELP}`,
      width: "88px",
      align: "end",
      sortable: true,
      cell: (row) => (
        <Authority value={row.sourcePageAuthority} label="Page Authority" />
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
      help: "When Moz first found this link. Moz can't sort by date.",
      width: "120px",
      align: "end",
      cell: (row) => <SeenDate value={row.firstSeen} />,
    },
    {
      id: "lastSeen",
      header: "Last seen",
      help: "When Moz last found this link on the page, or when it found it gone",
      width: "120px",
      align: "end",
      cell: (row) => (
        <SeenDate
          value={row.lostAt ?? row.lastSeen}
          title={
            row.lostAt
              ? `Last seen ${row.lastSeen ?? "–"}, gone by ${row.lostAt}`
              : undefined
          }
        />
      ),
    },
  ];

  return (
    <DataGrid
      scrollX
      label="Links"
      actionsWidth="72px"
      columns={columns}
      rows={rows}
      getRowId={(row) => `${row.sourceUrl} ${row.targetUrl} ${row.anchorText}`}
      sort={sort}
      onSort={onSort}
      rowActions={(row) => (
        <>
          <LookUpButton domain={sourceHost(row)} onLookUp={onLookUp} />
          <OpenLink url={row.sourceUrl} label="Open the linking page" />
        </>
      )}
    />
  );
}

/** Moz linking domains: one row per root domain that links here. */
export function MozDomainsTable({
  rows,
  sort,
  onSort,
  onLookUp,
}: {
  rows: MozLinkingDomainRow[];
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
      id: "lostPages",
      header: "Lost",
      help: "Of those pages, how many Moz found no longer link here",
      width: "80px",
      align: "end",
      cell: (row) => <Count value={row.lostPages} />,
    },
    {
      id: "domainAuthority",
      header: "Domain Authority",
      help: MOZ_DA_HELP,
      width: "136px",
      align: "end",
      sortable: true,
      cell: (row) => (
        <Authority value={row.domainAuthority} label="Domain Authority" />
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
  ];

  return (
    <DataGrid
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
  targetHost,
  sort,
  onSort,
}: {
  rows: MozTopPageRow[];
  targetHost: string;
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
      header: "External linking pages",
      width: "108px",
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
      header: "Page Authority",
      help: MOZ_PA_HELP,
      width: "136px",
      align: "end",
      sortable: true,
      cell: (row) => (
        <Authority value={row.pageAuthority} label="Page Authority" />
      ),
    },
    {
      id: "httpCode",
      header: "Status",
      help: "The HTTP status Moz got when it last crawled the page",
      width: "80px",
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
      scrollX
      actionsWidth="40px"
      label="Top pages"
      columns={columns}
      rows={rows}
      getRowId={(row) => row.page}
      sort={sort}
      onSort={onSort}
      rowActions={(row) => <OpenLink url={row.page} label="Open this page" />}
    />
  );
}
