import { CaretRightIcon } from "@phosphor-icons/react";
import { DEFAULT_BACKLINKS_SPAM_THRESHOLD } from "@/types/schemas/backlinks";
import { fmtInt, Favicon } from "@/client/components/optic";

/** Both providers report authority on a 0–100 scale. */
export function Authority({
  value,
  label,
}: {
  value: number | null | undefined;
  label: string;
}) {
  if (value == null) return <span className="o-nil">–</span>;
  return (
    <span className="o-kd" title={`${label}: ${value} of 100`}>
      <span className="o-mini" aria-hidden>
        <i style={{ width: `${Math.max(4, value)}%` }} />
      </span>
      <span className="o-n o-tnum">{Math.round(value)}</span>
    </span>
  );
}

/** Spam score, 0–100. Likely spam (the "hide spam" cut-off and above) shows in amber. */
export function SpamScore({ value }: { value: number | null | undefined }) {
  if (value == null)
    return (
      <span className="o-nil" title="Spam score unknown">
        –
      </span>
    );
  const likely = value >= DEFAULT_BACKLINKS_SPAM_THRESHOLD;
  return (
    <span
      className={likely ? "bl-spam o-tnum" : "o-tnum"}
      title={likely ? "Likely spam" : undefined}
    >
      {Math.round(value)}
    </span>
  );
}

/** A count where zero is quiet. */
export function Count({
  value,
  title,
}: {
  value: number | null | undefined;
  title?: string;
}) {
  if (value == null) return <span className="o-nil">–</span>;
  return (
    <span className={value === 0 ? "o-nil" : undefined} title={title}>
      {fmtInt(value)}
    </span>
  );
}

const dayFormat = new Intl.DateTimeFormat(undefined, {
  month: "short",
  day: "numeric",
});
const dayYearFormat = new Intl.DateTimeFormat(undefined, {
  month: "short",
  day: "numeric",
  year: "numeric",
});

/**
 * The crawler's "2026-11-30 05:09:18 +00:00" as an instant. A bare calendar
 * date is built as a local date, so it never shows as the day before west of UTC.
 */
function parseSeen(value: string) {
  const day = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (day) return new Date(Number(day[1]), Number(day[2]) - 1, Number(day[3]));
  const date = new Date(
    value.replace(/^(\S+) (\S+) ([+-]\d\d:\d\d)$/, "$1T$2$3"),
  );
  return Number.isNaN(date.getTime()) ? null : date;
}

/** A day, with the year only when it isn't this one. */
export function SeenDate({
  value,
  title,
}: {
  value: string | null | undefined;
  title?: string;
}) {
  const date = value ? parseSeen(value) : null;
  if (!date) return <span className="o-nil">–</span>;
  const format =
    date.getFullYear() === new Date().getFullYear() ? dayFormat : dayYearFormat;
  return (
    <span className="o-tnum" title={title ?? dayYearFormat.format(date)}>
      {format.format(date)}
    </span>
  );
}

export function hostOf(url: string) {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
}

/**
 * A path that keeps its end: when it doesn't fit, the middle gives way, since
 * pages on one site differ in their last segment and query, not their first.
 */
function SplitPath({ path, query }: { path: string; query: string }) {
  const cut = path.lastIndexOf("/", path.length - 2) + 1;
  // A bare leading slash stays with the end; there's no middle to give way.
  const head = cut > 1 ? path.slice(0, cut) : "";
  const tail = cut > 1 ? path.slice(cut) : path;
  return (
    <span className="bl-split">
      {head ? <span className="bl-split-head">{head}</span> : null}
      <span className="bl-split-tail">
        {tail}
        {query ? <span className="bl-q">{query}</span> : null}
      </span>
    </span>
  );
}

/** A linking page's path, its end kept and its query string quieter. */
export function PathText({ url }: { url: string }) {
  try {
    const parsed = new URL(url);
    return <SplitPath path={parsed.pathname} query={parsed.search} />;
  } catch {
    return <>{url}</>;
  }
}

/**
 * A URL on the looked-up site, shortened to what differs: the path, with the
 * host only when it isn't the target's own ("app.openseo.so/sign-up").
 */
export function PageText({
  url,
  targetHost,
}: {
  url: string;
  targetHost: string;
}) {
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.replace(/^www\./, "");
    return (
      <SplitPath
        path={`${host === targetHost ? "" : host}${parsed.pathname}`}
        query={parsed.search}
      />
    );
  } catch {
    return <>{url}</>;
  }
}

export function LinkSource({
  domain,
  url,
  child,
  expanded,
  onToggle,
  lost,
  broken,
  loadedOnly,
}: {
  domain: string;
  url: string | null;
  child: boolean;
  expanded: boolean;
  onToggle?: () => void;
  lost: boolean;
  broken?: boolean;
  loadedOnly?: boolean;
}) {
  if (child) {
    return (
      <span className="bl-src bl-child" title={url ?? undefined}>
        <span className="bl-path">{url ? <PathText url={url} /> : "–"}</span>
      </span>
    );
  }
  return (
    <span className="bl-src">
      {onToggle ? (
        <button
          type="button"
          className="bl-chev"
          aria-expanded={expanded}
          aria-label={`${expanded ? "Hide" : "Show"} ${loadedOnly ? "loaded" : "all"} links from ${domain}`}
          tabIndex={-1}
          onClick={(event) => {
            event.stopPropagation();
            onToggle();
          }}
        >
          <CaretRightIcon aria-hidden />
        </button>
      ) : null}
      <Favicon domain={domain} />
      <span className="bl-src-text" title={url ?? undefined}>
        <b>{domain || "–"}</b>
        {url ? (
          <span className="bl-path">
            <PathText url={url} />
          </span>
        ) : null}
      </span>
      {lost ? <span className="bl-flag bl-flag-bad">Lost</span> : null}
      {broken ? (
        <span className="bl-flag" title="This link points to a broken page">
          Broken
        </span>
      ) : null}
    </span>
  );
}
