import { CaretRightIcon, MagnifyingGlassIcon } from "@phosphor-icons/react";
import {
  DataGrid,
  Spinner,
  type GridColumn,
  type GridSort,
  Favicon,
} from "@/client/components/optic";
import type { BacklinksRow } from "../backlinksPageTypes";
import type { BacklinksDomainExpansion } from "../useBacklinksDomainExpansion";
import { Authority, PageText, PathText, SeenDate, SpamScore } from "./cells";
import { AUTHORITY_HELP, OpenLink, SPAM_HELP } from "./shared";

/**
 * Rows of the links table. With one link per domain, each domain's row can
 * open to list the domain's other links under it, with a status row while they
 * load.
 */
type LinkDisplayRow =
  | {
      kind: "link";
      id: string;
      row: BacklinksRow;
      child: boolean;
      expanded: boolean;
    }
  | {
      kind: "status";
      id: string;
      domain: string;
      status: "loading" | "error" | "empty";
    };

function buildDisplayRows(
  rows: BacklinksRow[],
  expansion: BacklinksDomainExpansion | null,
): LinkDisplayRow[] {
  const out: LinkDisplayRow[] = [];
  rows.forEach((row, index) => {
    const domain = row.domainFrom;
    const expanded = Boolean(
      expansion && domain && expansion.expandedDomains.has(domain),
    );
    out.push({ kind: "link", id: `r${index}`, row, child: false, expanded });
    if (!expansion || !expanded || !domain) return;

    const entry = expansion.entriesByDomain[domain];
    if (!entry || entry.status === "loading" || entry.status === "error") {
      out.push({
        kind: "status",
        id: `r${index}-s`,
        domain,
        status: entry?.status ?? "loading",
      });
      return;
    }
    // The domain's row already shows its strongest link; list the rest.
    const others = entry.rows.filter(
      (child) =>
        !(
          child.urlFrom === row.urlFrom &&
          child.urlTo === row.urlTo &&
          child.anchor === row.anchor
        ),
    );
    if (others.length === 0) {
      out.push({ kind: "status", id: `r${index}-s`, domain, status: "empty" });
      return;
    }
    others.forEach((child, childIndex) =>
      out.push({
        kind: "link",
        id: `r${index}-${childIndex}`,
        row: child,
        child: true,
        expanded: false,
      }),
    );
  });
  return out;
}

const bareDomain = (domain: string | null) =>
  domain?.replace(/^www\./, "") ?? "";

/** Follow or not, in one word: UGC and sponsored links are a kind of nofollow. */
function FollowCell({ row }: { row: BacklinksRow }) {
  if (row.isDofollow == null) return <span className="o-nil">–</span>;
  const word = row.relAttributes.includes("sponsored")
    ? "Sponsored"
    : row.relAttributes.includes("ugc")
      ? "UGC"
      : row.isDofollow
        ? "Follow"
        : "Nofollow";
  return (
    <span
      className={row.isDofollow ? undefined : "bl-nofollow"}
      title={
        row.relAttributes.length > 0
          ? `rel="${row.relAttributes.join(" ")}"`
          : undefined
      }
    >
      {word}
    </span>
  );
}

function SourceCell({
  item,
  onToggle,
}: {
  item: LinkDisplayRow;
  onToggle: ((domain: string) => void) | null;
}) {
  if (item.kind === "status") {
    return (
      <span className="bl-status" role="status">
        {item.status === "loading" ? (
          <>
            <Spinner size="xs" />
            Loading the other links from {bareDomain(item.domain)}
          </>
        ) : item.status === "error" ? (
          <span className="bl-bad">
            Couldn't load the other links from {bareDomain(item.domain)}.
          </span>
        ) : (
          `No other links from ${bareDomain(item.domain)}.`
        )}
      </span>
    );
  }
  const { row } = item;
  if (item.child) {
    return (
      <span className="bl-src bl-child" title={row.urlFrom ?? undefined}>
        <span className="bl-path">
          {row.urlFrom ? <PathText url={row.urlFrom} /> : "–"}
        </span>
      </span>
    );
  }
  const domain = bareDomain(row.domainFrom);
  return (
    <span className="bl-src">
      {onToggle && row.domainFrom ? (
        <button
          type="button"
          className="bl-chev"
          aria-expanded={item.expanded}
          aria-label={`${item.expanded ? "Hide" : "Show"} all links from ${domain}`}
          tabIndex={-1}
          onClick={(event) => {
            event.stopPropagation();
            onToggle(row.domainFrom ?? "");
          }}
        >
          <CaretRightIcon aria-hidden />
        </button>
      ) : null}
      <Favicon domain={domain} />
      <span className="bl-src-text" title={row.urlFrom ?? undefined}>
        <b>{domain || "–"}</b>
        {row.urlFrom ? (
          <span className="bl-path">
            <PathText url={row.urlFrom} />
          </span>
        ) : null}
      </span>
      {row.isLost ? <span className="bl-flag bl-flag-bad">Lost</span> : null}
      {row.isBroken ? (
        <span className="bl-flag" title="This link points to a broken page">
          Broken
        </span>
      ) : null}
    </span>
  );
}

function AnchorCell({ row }: { row: BacklinksRow }) {
  const type =
    row.itemType && row.itemType !== "anchor"
      ? row.itemType.charAt(0).toUpperCase() + row.itemType.slice(1)
      : null;
  return (
    <span className="bl-anchor">
      {type ? <span className="bl-type">{type}</span> : null}
      {row.anchor ? (
        <span className="bl-anchor-text" title={row.anchor}>
          {row.anchor}
        </span>
      ) : (
        <span className="o-nil">No anchor text</span>
      )}
      {row.linksCount != null && row.linksCount > 1 ? (
        <span
          className="bl-times"
          title={`This page links here ${row.linksCount} times`}
        >
          ×{row.linksCount}
        </span>
      ) : null}
    </span>
  );
}

/** Links: one row per link, or each domain's strongest link with the rest folded under it. */
export function LinksTable({
  loading,
  rows,
  targetHost,
  sort,
  onSort,
  expansion,
  onLookUp,
}: {
  rows: BacklinksRow[];
  /** The looked-up host, so link targets show only their path. */
  targetHost: string;
  loading?: boolean;
  sort: GridSort;
  onSort: (field: string) => void;
  /** Present with one link per domain; null when listing all links. */
  expansion: BacklinksDomainExpansion | null;
  onLookUp: (domain: string) => void;
}) {
  const displayRows = buildDisplayRows(rows, expansion);
  const toggle = expansion?.toggleDomain ?? null;
  const linkCell =
    (render: (row: BacklinksRow) => React.ReactNode) =>
    (item: LinkDisplayRow) =>
      item.kind === "link" ? render(item.row) : null;

  const columns: GridColumn<LinkDisplayRow>[] = [
    {
      id: "source",
      header: "Linking page",
      // Wide enough on a laptop for a typical site name and a path stub;
      // phones narrow it (backlinks.css) to keep a second column in view.
      width: "minmax(var(--bl-site-min, 220px), 2.4fr)",
      cell: (item) => <SourceCell item={item} onToggle={toggle} />,
    },
    {
      id: "anchor",
      header: "Anchor text",
      width: "minmax(120px, 1.2fr)",
      cell: linkCell((row) => <AnchorCell row={row} />),
    },
    {
      id: "target",
      header: "Links to",
      width: "minmax(90px, 0.9fr)",
      cell: linkCell((row) =>
        row.urlTo ? (
          <span className="bl-target" title={row.urlTo}>
            <PageText url={row.urlTo} targetHost={targetHost} />
          </span>
        ) : (
          <span className="o-nil">–</span>
        ),
      ),
    },
    {
      id: "follow",
      header: "Follow",
      help: "Follow links pass authority to the page. Nofollow, UGC and sponsored links ask search engines not to.",
      width: "96px",
      cell: linkCell((row) => <FollowCell row={row} />),
    },
    {
      id: "domainRank",
      header: "Domain authority",
      help: `Authority of the linking site. ${AUTHORITY_HELP}`,
      width: "136px",
      align: "end",
      sortable: true,
      cell: linkCell((row) => (
        <Authority value={row.domainFromRank} label="Domain authority" />
      )),
    },
    {
      id: "rank",
      header: "Link authority",
      help: `Authority this one link carries, from the linking page's own authority and how many links it gives out. ${AUTHORITY_HELP}`,
      width: "124px",
      align: "end",
      sortable: true,
      cell: linkCell((row) => (
        <Authority value={row.rank} label="Link authority" />
      )),
    },
    {
      id: "spamScore",
      header: "Spam",
      help: `Spam score of the link, 0–100. ${SPAM_HELP}`,
      width: "72px",
      align: "end",
      sortable: true,
      cell: linkCell((row) => <SpamScore value={row.spamScore} />),
    },
    {
      id: "firstSeen",
      header: "First seen",
      help: "When the crawler first found this link",
      width: "104px",
      align: "end",
      sortable: true,
      cell: linkCell((row) => (
        <SeenDate
          value={row.firstSeen}
          title={
            row.lastSeen
              ? `${row.isLost ? "Lost" : "Last seen"} ${row.lastSeen.slice(0, 10)}`
              : undefined
          }
        />
      )),
    },
  ];

  return (
    <DataGrid
      loading={loading ? 10 : false}
      virtualize
      scrollX
      label="Links"
      actionsWidth="72px"
      columns={columns}
      rows={displayRows}
      getRowId={(item) => item.id}
      sort={sort}
      onSort={onSort}
      isChildRow={(item) => item.kind === "status" || item.child}
      onRowOpen={
        toggle
          ? (item) => {
              if (item.kind === "link" && !item.child && item.row.domainFrom)
                toggle(item.row.domainFrom);
            }
          : undefined
      }
      rowActions={(item) =>
        item.kind === "link" && item.row.urlFrom ? (
          <>
            {item.child ? null : (
              <button
                type="button"
                className="o-btn o-btn-quiet o-sm o-icon-btn"
                aria-label={`Look up links to ${bareDomain(item.row.domainFrom)}`}
                title="Look up this site's backlinks in a new tab"
                tabIndex={-1}
                onClick={() => onLookUp(bareDomain(item.row.domainFrom))}
              >
                <MagnifyingGlassIcon aria-hidden />
              </button>
            )}
            <OpenLink url={item.row.urlFrom} label="Open the linking page" />
          </>
        ) : null
      }
    />
  );
}
