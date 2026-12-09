import type { ReactNode } from "react";
import type { SitemapsData } from "./sitemapQueries";

type TrackedRow = SitemapsData["tracked"][number];

const count = (value: number) => value.toLocaleString();

/** Google's view of one tracked sitemap, as a few badges. */
function GoogleBadges({ google }: { google: TrackedRow["google"] }) {
  if (google.state === "not_connected") {
    return <span className="o-ws-status">Google: not connected</span>;
  }
  if (google.state === "unknown") {
    return <span className="o-ws-status">Google: unknown</span>;
  }
  if (google.state === "missing") {
    return (
      <span className="o-ws-status" data-tone="warn">
        {google.outsideProperty
          ? "Outside the Search Console property"
          : "Missing in Google"}
      </span>
    );
  }
  return (
    <>
      <span className="o-ws-status" data-tone="ok">
        Google ✓
      </span>
      {google.isPending ? <span className="o-ws-status">Pending</span> : null}
      {google.errors > 0 ? (
        <span className="o-ws-status" data-tone="bad">
          {count(google.errors)} error{google.errors === 1 ? "" : "s"}
        </span>
      ) : null}
      {google.warnings > 0 ? (
        <span className="o-ws-status" data-tone="warn">
          {count(google.warnings)} warning{google.warnings === 1 ? "" : "s"}
        </span>
      ) : null}
      {google.submitted !== null ? (
        <span>
          {count(google.indexed ?? 0)} of {count(google.submitted)} indexed
        </span>
      ) : null}
    </>
  );
}

/** Bing's view of one tracked sitemap, from the last sync. */
function BingBadges({
  bing,
  stale,
}: {
  bing: TrackedRow["bing"];
  stale: boolean;
}) {
  if (bing.state === "not_connected") {
    return <span className="o-ws-status">Bing: not connected</span>;
  }
  if (bing.state === "unknown") {
    return <span className="o-ws-status">Bing: not synced yet</span>;
  }
  if (bing.state === "missing") {
    return stale ? (
      <span className="o-ws-status">Not in Bing's last sync</span>
    ) : (
      <span className="o-ws-status" data-tone="warn">
        Missing in Bing
      </span>
    );
  }
  return (
    <>
      <span className="o-ws-status" data-tone="ok">
        Bing ✓
      </span>
      {bing.status && bing.status !== "Success" ? (
        <span className="o-ws-status" data-tone="warn">
          {bing.status}
        </span>
      ) : null}
      {bing.urlCount !== null ? <span>{count(bing.urlCount)} URLs</span> : null}
    </>
  );
}

/** One sitemap URL with its marks and row actions. */
export function SitemapRow({
  url,
  badges,
  actions,
}: {
  url: string;
  badges?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <li className="fk-ix-row">
      <div className="fk-ix-row-main">
        <p className="fk-mono">{url}</p>
        {badges ? <div className="fk-ix-marks">{badges}</div> : null}
      </div>
      {actions ? <div className="fk-ix-row-actions">{actions}</div> : null}
    </li>
  );
}

export function TrackedBadges({
  row,
  bingStale,
}: {
  row: TrackedRow;
  bingStale: boolean;
}) {
  return (
    <>
      <GoogleBadges google={row.google} />
      <BingBadges bing={row.bing} stale={bingStale} />
    </>
  );
}

/** A titled list of sitemap rows; renders nothing when empty. */
export function SitemapSection({
  title,
  total,
  description,
  action,
  children,
}: {
  title: string;
  total: number;
  description?: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  if (total === 0) return null;
  return (
    <section>
      <div className="fk-ix-head">
        <h3>
          {title}
          <span className="o-count">{total.toLocaleString()}</span>
        </h3>
        <span className="o-grow" />
        {action}
      </div>
      {description ? <p className="fk-ix-head-note">{description}</p> : null}
      <ul className="fk-ix-rows">{children}</ul>
    </section>
  );
}
