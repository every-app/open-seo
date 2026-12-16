import type { ReactNode } from "react";
import {
  CaretDownIcon,
  CopyIcon,
  DownloadSimpleIcon,
  BracketsCurlyIcon,
  FileXlsIcon,
  TableIcon,
} from "@phosphor-icons/react";
import { cn } from "cn";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/client/components/ui/dropdown-menu";
import { cssVars, Spinner } from "@/client/components/optic";
import {
  getErrorCode,
  getStandardErrorMessage,
} from "@/client/lib/error-messages";
import type { IssueSeverity } from "@/shared/audit-issues";
import { AuditStatus } from "@/shared/audit-status";

/* Display atoms the audit and Lighthouse pages share, in the Optic finish. */

export const SEVERITIES = ["critical", "warning", "info"] as const;

export const SEVERITY_META: Record<
  IssueSeverity,
  { label: string; plural: string; color: string }
> = {
  critical: { label: "Critical", plural: "Critical", color: "var(--o-bad)" },
  warning: { label: "Warning", plural: "Warnings", color: "var(--o-warn)" },
  info: { label: "Notice", plural: "Notices", color: "var(--o-info)" },
};

/** A coloured dot and the severity's name. */
export function SeverityLabel({
  severity,
  children,
}: {
  severity: IssueSeverity;
  children?: ReactNode;
}) {
  return (
    <span
      className="o-sev"
      style={cssVars({ "--c": SEVERITY_META[severity].color })}
    >
      <i className="o-dot" aria-hidden />
      {children ?? SEVERITY_META[severity].label}
    </span>
  );
}

/** Where an audit run stands, as a word with a mark before it. */
export function AuditStatusLabel({ status }: { status: AuditStatus }) {
  // A running audit's progress shows once, in its progress panel: here it is
  // a word with a dot like the other states.
  const [tone, label] =
    status === AuditStatus.Running
      ? ["run", "Running"]
      : status === AuditStatus.Completed
        ? ["ok", "Done"]
        : status === AuditStatus.Refused
          ? ["warn", "Blocked"]
          : ["bad", "Failed"];
  return (
    <span className="o-audit-status" data-tone={tone}>
      <i className="o-dot" aria-hidden />
      {label}
    </span>
  );
}

/** An HTTP status code, coloured by class. */
export function HttpCode({
  code,
  failed = false,
}: {
  code: number | null;
  /** The fetch or render failed, so there is no status to show. */
  failed?: boolean;
}) {
  if (failed) {
    return (
      <span
        className="o-code"
        data-tone="bad"
        title="Fetching or rendering failed, so this page was not checked for content issues."
      >
        Failed
      </span>
    );
  }
  if (!code) return <span className="o-nil">–</span>;
  const tone =
    code >= 200 && code < 300
      ? "ok"
      : code >= 300 && code < 400
        ? "warn"
        : "bad";
  return (
    <span className="o-code o-tnum" data-tone={tone}>
      {code}
    </span>
  );
}

type ScoreBand = "good" | "fair" | "poor";

/** Lighthouse bands: 90 and up is good, 50 to 89 needs work, below 50 is poor. */
export function scoreBand(score: number | null | undefined): ScoreBand | null {
  if (score == null) return null;
  if (score >= 90) return "good";
  if (score >= 50) return "fair";
  return "poor";
}

const BAND_WORD: Record<ScoreBand, string> = {
  good: "Good",
  fair: "Needs work",
  poor: "Poor",
};

/** A Lighthouse score in a table cell. */
export function Score({ score }: { score: number | null }) {
  const band = scoreBand(score);
  if (score == null || !band) return <span className="o-nil">–</span>;
  return (
    <span className="o-score o-tnum" data-band={band} title={BAND_WORD[band]}>
      {score}
    </span>
  );
}

/** A Lighthouse score as a ring, for summaries. */
export function ScoreRing({
  label,
  score,
  size = 56,
}: {
  label: string;
  score: number | null;
  size?: number;
}) {
  const band = scoreBand(score);
  const stroke = size >= 56 ? 4 : 3;
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const arc = ((score ?? 0) / 100) * circumference;
  return (
    <figure
      className="o-ring"
      data-band={band ?? undefined}
      style={cssVars({ "--size": `${size}px` })}
    >
      <span className="o-ring-dial">
        <svg viewBox={`0 0 ${size} ${size}`} aria-hidden>
          <circle
            className="o-ring-track"
            cx={size / 2}
            cy={size / 2}
            r={radius}
            strokeWidth={stroke}
          />
          {band ? (
            <circle
              className="o-ring-arc"
              cx={size / 2}
              cy={size / 2}
              r={radius}
              strokeWidth={stroke}
              strokeDasharray={`${arc} ${circumference}`}
            />
          ) : null}
        </svg>
        <span className="o-ring-n o-tnum">{score ?? "–"}</span>
      </span>
      <figcaption>
        {label}
        <span className="o-sr">
          {band ? `, ${BAND_WORD[band].toLowerCase()}` : ", no score"}
        </span>
      </figcaption>
    </figure>
  );
}

/** A thin progress bar. `value` is 0 to 1; null shows an indeterminate sweep. */
export function ProgressBar({
  value,
  label,
}: {
  value: number | null;
  label: string;
}) {
  return (
    <div
      className="o-progress"
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={value == null ? undefined : Math.round(value * 100)}
      data-indeterminate={value == null ? "" : undefined}
    >
      <i style={value == null ? undefined : { width: `${value * 100}%` }} />
    </div>
  );
}

export function fmtMs(ms: number | null | undefined) {
  if (ms == null) return "–";
  if (ms >= 1000) return `${(ms / 1000).toFixed(1)} s`;
  return `${Math.round(ms)} ms`;
}

/** "42s", "3m 10s", "1h 4m". */
export function fmtDuration(ms: number) {
  const seconds = Math.max(0, Math.round(ms / 1000));
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ${seconds % 60}s`;
  return `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
}

type ExportAction = "sheets" | "csv" | "excel" | "json" | "copy-json";

const ACTIONS: Record<
  ExportAction,
  { label: string; icon: typeof DownloadSimpleIcon }
> = {
  sheets: { label: "Open in Google Sheets", icon: TableIcon },
  csv: { label: "Download CSV", icon: DownloadSimpleIcon },
  excel: { label: "Download for Excel", icon: FileXlsIcon },
  json: { label: "Download JSON", icon: BracketsCurlyIcon },
  "copy-json": { label: "Copy JSON", icon: CopyIcon },
};

/**
 * The Optic export menu, with JSON and with labelled scopes ("This category",
 * "All issues"). Local until the shared `ExportMenu` takes both.
 */
export function AuditExportMenu<A extends ExportAction>({
  scopes,
  onExport,
  disabled = false,
  busy = false,
}: {
  scopes: { id: string; label: string; actions: A[] }[];
  onExport: (action: A, scope: string) => void;
  disabled?: boolean;
  busy?: boolean;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        disabled={disabled || busy}
        render={<button type="button" className="o-btn o-btn-secondary o-sm" />}
      >
        {busy ? <Spinner size="xs" /> : <DownloadSimpleIcon aria-hidden />}
        <span className="o-export-label">Export</span>
        <CaretDownIcon aria-hidden />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" sideOffset={8} className="w-64 p-1.5">
        {scopes.map((scope, index) => (
          <DropdownMenuGroup key={scope.id}>
            {index > 0 ? <DropdownMenuSeparator /> : null}
            <DropdownMenuLabel>{scope.label}</DropdownMenuLabel>
            {scope.actions.map((action) => {
              const Icon = ACTIONS[action].icon;
              return (
                <DropdownMenuItem
                  key={action}
                  onClick={() => onExport(action, scope.id)}
                >
                  <Icon aria-hidden />
                  {ACTIONS[action].label}
                </DropdownMenuItem>
              );
            })}
          </DropdownMenuGroup>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** A row in a notices panel: one icon, a title, a sentence or two, actions. */
export function Notice({
  tone = "warn",
  icon,
  title,
  children,
  actions,
}: {
  tone?: "warn" | "bad" | "ok" | "info";
  icon: ReactNode;
  title: ReactNode;
  children?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div
      className={cn("o-note-row")}
      data-tone={tone}
      role={tone === "bad" ? "alert" : undefined}
    >
      <span className="o-note-ic">{icon}</span>
      <div className="o-note-body">
        <h3>{title}</h3>
        {children ? <div className="o-note-text">{children}</div> : null}
        {actions ? <div className="o-note-actions">{actions}</div> : null}
      </div>
    </div>
  );
}

/** Issue counts by severity, each severity in its own slot so columns line up. */
export function SeverityTally({
  counts,
}: {
  counts: Record<IssueSeverity, number>;
}) {
  return (
    <span className="o-tally">
      {SEVERITIES.map((severity) =>
        counts[severity] > 0 ? (
          <span
            key={severity}
            className="o-tally-i o-tnum"
            style={cssVars({ "--c": SEVERITY_META[severity].color })}
            title={`${counts[severity]} ${SEVERITY_META[severity].plural.toLowerCase()}`}
          >
            <i className="o-dot" aria-hidden />
            {counts[severity]}
            <span className="o-sr">
              {" "}
              {SEVERITY_META[severity].plural.toLowerCase()}
            </span>
          </span>
        ) : (
          // An empty slot keeps each severity in its own column.
          <span key={severity} className="o-tally-i" aria-hidden />
        ),
      )}
    </span>
  );
}

/**
 * A known error's message, or the fallback, so a library's raw error text
 * ("… data is undefined", "Failed to fetch") never reaches the page.
 */
export function errorText(error: unknown, fallback: string) {
  return getErrorCode(error)
    ? getStandardErrorMessage(error, fallback)
    : fallback;
}
