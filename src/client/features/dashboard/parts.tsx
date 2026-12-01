import { Fragment, type ComponentType, type ReactNode } from "react";
import { Link, type LinkProps } from "@tanstack/react-router";
import { Popover } from "@base-ui/react/popover";
import {
  ArrowDownIcon,
  ArrowUpIcon,
  CaretRightIcon,
  InfoIcon,
} from "@phosphor-icons/react";
import { cn } from "cn";
import { getStandardErrorMessage } from "@/client/lib/error-messages";
import { parseDbTimestamp } from "@/client/lib/db-timestamp";
import { safeHttpUrl } from "@/shared/safe-url";
import { fmtInt } from "@/client/components/optic";

/* Building blocks shared by the dashboard's panels. */

/**
 * An overview panel: a glass slab whose head carries the source, its period
 * and the one action that opens the full report. The body fills the height
 * the grid row gives it, so side-by-side panels stay level.
 */
export function DashPanel({
  id,
  title,
  icon,
  meta,
  action,
  children,
  className,
  wide = false,
}: {
  id: string;
  title: string;
  icon?: ReactNode;
  /** Period or freshness, quiet, beside the title. */
  meta?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
  /** Spans both columns of the overview grid. */
  wide?: boolean;
}) {
  return (
    <section
      id={id}
      className={cn(
        "o-panel o-thick o-cast o-dash-panel",
        wide && "o-wide",
        className,
      )}
      aria-labelledby={`${id}-title`}
    >
      <header className="o-dash-head">
        {icon ? <span className="o-dash-src">{icon}</span> : null}
        <h2 className="o-panel-title" id={`${id}-title`}>
          {title}
        </h2>
        {meta ? <span className="o-dash-meta">{meta}</span> : null}
        <span className="o-grow" />
        {action}
      </header>
      {children}
    </section>
  );
}

/** Quiet facts beside a panel title, separated by dots: "50 pages · scanned Nov 27". */
export function MetaParts({ parts }: { parts: (ReactNode | null | false)[] }) {
  const shown = parts.filter((part) => part !== null && part !== false);
  return (
    <>
      {shown.map((part, index) => (
        <Fragment key={index}>
          {index > 0 ? (
            <span className="o-dash-dotsep" aria-hidden>
              ·
            </span>
          ) : null}
          <span className={index === 0 ? "o-dash-meta-strong" : undefined}>
            {part}
          </span>
        </Fragment>
      ))}
    </>
  );
}

/** The action that ends a panel: a quiet link with a chevron. */
export function PanelLink({
  children,
  ...link
}: LinkProps & { children: ReactNode; "aria-label"?: string }) {
  return (
    <Link {...link} className="o-btn o-btn-quiet o-sm o-dash-link">
      {children}
      <CaretRightIcon aria-hidden />
    </Link>
  );
}

/**
 * A change against the previous period: up and green when it improved, down
 * and red when it got worse. `lowerIsBetter` is for positions, where a smaller
 * number is a better ranking. Null means there is nothing to compare with.
 */
export function Delta({
  change,
  unit = "%",
  lowerIsBetter = false,
  label,
}: {
  change: number | null;
  unit?: string;
  lowerIsBetter?: boolean;
  /** What the change is measured against, for screen readers and the tooltip. */
  label?: string;
}) {
  if (change == null)
    return <span className="o-delta o-flat">No earlier data</span>;
  if (change === 0)
    return (
      <span className="o-delta o-flat" title={label}>
        No change
      </span>
    );
  const better = lowerIsBetter ? change < 0 : change > 0;
  // Positions point the way the ranking moved: a lower number is "up".
  const Icon = better ? ArrowUpIcon : ArrowDownIcon;
  return (
    <span className={cn("o-delta", better ? "o-up" : "o-down")} title={label}>
      <Icon aria-hidden />
      <span className="o-sr">{better ? "Improved" : "Worse"} by </span>
      {fmtDelta(Math.abs(change))}
      {unit}
    </span>
  );
}

function fmtDelta(value: number) {
  return Number.isInteger(value) ? fmtInt(value) : value.toFixed(1);
}

/** One headline number: label, value and its change. */
export function Stat({
  label,
  value,
  children,
  nil = false,
}: {
  label: string;
  value: ReactNode;
  /** The change, under the value. */
  children?: ReactNode;
  nil?: boolean;
}) {
  return (
    <div className="o-stat">
      <dt>{label}</dt>
      <dd className={cn("o-v", nil && "o-nil")}>{value}</dd>
      {children ? <dd className="o-d">{children}</dd> : null}
    </div>
  );
}

/** A link out to a page on the web, truncated, with the full URL as its title. */
export function ExternalPage({
  url,
  label,
}: {
  url: string | null;
  label?: string | null;
}) {
  const href = safeHttpUrl(url);
  if (!href) return <span className="o-nil">{label || "–"}</span>;
  return (
    <a
      className="o-dash-ext"
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      title={url ?? undefined}
      onClick={(event) => event.stopPropagation()}
    >
      {label || url}
    </a>
  );
}

/** Says when a section shows saved results because a refresh failed or is due. */
export function Freshness({
  stale,
  refreshError,
}: {
  stale: boolean;
  refreshError: string | null;
}) {
  if (!stale && !refreshError) return null;
  return (
    <p role="status" className="o-dash-fresh">
      Showing saved results
      {refreshError
        ? `. ${getStandardErrorMessage(new Error(refreshError), "Could not update.")}`
        : ""}
      {refreshError === "INSUFFICIENT_CREDITS" ? (
        <Link to="/billing" className="o-dash-inline-link">
          Add credits
        </Link>
      ) : null}
    </p>
  );
}

/** A small "i" that opens a glass note explaining where a list comes from. */
export function InfoTip({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <Popover.Root>
      <Popover.Trigger
        aria-label={label}
        className="o-btn o-btn-quiet o-sm o-icon-btn o-dash-info"
      >
        <InfoIcon aria-hidden />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner sideOffset={6} align="start" className="z-50">
          <Popover.Popup
            data-slot="popover-content"
            className="o-dash-note o-dialog-body"
          >
            {children}
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}

/** "/pricing" from a full URL, for columns where every page is on one site. */
export function pathOf(url: string | null | undefined) {
  if (!url) return null;
  try {
    const parsed = new URL(url);
    return `${parsed.pathname}${parsed.search}` || "/";
  } catch {
    return url;
  }
}

/** "Nov 28" from a database timestamp. */
export function formatDay(timestamp: string): string {
  const date = parseDbTimestamp(timestamp);
  if (Number.isNaN(date.getTime())) return timestamp;
  return date.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

/** "Nov 28" from a backlink date ("2026-11-28 08:00:00 +00:00"), read as a day. */
export function formatSeenDay(value: string): string {
  const [year, month, day] = value.slice(0, 10).split("-").map(Number);
  if (!year || !month || !day) return value;
  return new Date(year, month - 1, day).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
  });
}

/** A ghost line of a given width, for loading panels. */
export function Ghost({
  width,
  height,
  className,
}: {
  width: number | string;
  height?: number;
  className?: string;
}) {
  return (
    <span
      className={cn("o-ghost", className)}
      style={{ width, height }}
      aria-hidden
    />
  );
}

/** A panel's own small error, with a retry. Data already shown stays. */
export function PanelError({
  title,
  error,
  onRetry,
  retrying,
  icon: Icon,
}: {
  title: string;
  error?: unknown;
  onRetry?: () => void;
  retrying?: boolean;
  icon?: ComponentType<{ "aria-hidden"?: boolean }>;
}) {
  return (
    <div className="o-msg o-compact o-dash-fill" role="alert">
      {Icon ? (
        <span className="o-ic o-bad">
          <Icon aria-hidden />
        </span>
      ) : null}
      <h3>{title}</h3>
      {error ? (
        <p>{getStandardErrorMessage(error, "Something went wrong.")}</p>
      ) : null}
      {onRetry ? (
        <div className="o-actions">
          <button
            type="button"
            className="o-btn o-btn-secondary o-sm"
            disabled={retrying}
            onClick={onRetry}
          >
            Try again
          </button>
        </div>
      ) : null}
    </div>
  );
}
