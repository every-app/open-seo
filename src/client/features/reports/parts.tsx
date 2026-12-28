import { useEffect, useRef } from "react";
import { Link } from "@tanstack/react-router";
import {
  ArrowClockwiseIcon,
  FileTextIcon,
  GlobeIcon,
  MagnifyingGlassIcon,
  XIcon,
} from "@phosphor-icons/react";
import type { ReportListItem } from "@/serverFunctions/reports";
import { REPORT_MAX_SUMMARY_CHARS } from "@/types/schemas/reports";
import type { ActiveReport } from "./ReportGenerator";
import { Spinner } from "@/client/components/optic";

export function ReportTitle({
  report,
  projectId,
}: {
  report: ReportListItem | ActiveReport;
  projectId: string;
}) {
  const progress = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    // On a phone the first row may be below all three report options.
    progress.current?.scrollIntoView({ block: "nearest" });
  }, [report.id]);
  if ("stop" in report)
    return (
      <span className="o-rp-title o-rp-generating" ref={progress} role="status">
        <Spinner />
        <span>
          <span>{report.title}</span>
          <small>{report.status}</small>
        </span>
      </span>
    );
  return (
    <span className="o-rp-title">
      <FileTextIcon aria-hidden />
      <Link
        to="/p/$projectId/reports/$reportId"
        params={{ projectId, reportId: report.id }}
        title={report.title}
        // The row opens the report too; this keeps cmd-click and
        // middle-click working without opening it twice.
        onClick={(event) => event.stopPropagation()}
        tabIndex={-1}
      >
        <span>{report.title}</span>
        {report.preview && (
          <small title={report.preview}>{report.preview}</small>
        )}
      </Link>
      {report.shareToken ? (
        <span className="o-rp-public" title="Anyone with the link can read it">
          <GlobeIcon aria-hidden />
          <span>Public</span>
        </span>
      ) : null}
    </span>
  );
}

export function SearchField({
  value,
  onChange,
}: {
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <div className="o-field o-rp-filter">
      <MagnifyingGlassIcon aria-hidden />
      <input
        type="search"
        value={value}
        placeholder="Search saved reports"
        aria-label="Search saved reports"
        maxLength={REPORT_MAX_SUMMARY_CHARS}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Escape" && value) {
            event.preventDefault();
            onChange("");
          }
        }}
      />
      {value ? (
        <button
          type="button"
          className="o-rp-clear"
          aria-label="Clear search"
          onClick={() => onChange("")}
        >
          <XIcon aria-hidden />
        </button>
      ) : null}
    </div>
  );
}

/** "Try again" for a failed load, with a spinner while it retries. */
export function RetryButton({
  pending,
  onClick,
}: {
  pending: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className="o-btn o-btn-secondary o-sm"
      disabled={pending}
      onClick={onClick}
    >
      {pending ? <Spinner size="xs" /> : <ArrowClockwiseIcon aria-hidden />}
      Try again
    </button>
  );
}

/** "Reports ›": the way back to the reports list. */
export function ReportsCrumb({ projectId }: { projectId: string }) {
  return (
    <Link
      className="o-crumb-link"
      to="/p/$projectId/reports"
      params={{ projectId }}
    >
      Reports
    </Link>
  );
}
