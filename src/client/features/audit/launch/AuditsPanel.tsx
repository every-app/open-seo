import { useReadOnly } from "@/client/features/team/readOnly";
import { AuditTrigger } from "@/shared/audit-schedule";
import { useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import type { UseQueryResult } from "@tanstack/react-query";
import {
  ArrowClockwiseIcon,
  CaretRightIcon,
  FileMagnifyingGlassIcon,
  GaugeIcon,
  LinkBreakIcon,
  ScanIcon,
  TextTIcon,
  TrashIcon,
  WarningIcon,
} from "@phosphor-icons/react";
import {
  ConfirmAction,
  DataGrid,
  fmtInt,
  type GridColumn,
  PanelHead,
  SectionMessage,
  Spinner,
} from "@/client/components/optic";
import type { getAuditHistory } from "@/serverFunctions/audit";
import { AuditStatus } from "@/shared/audit-status";
import {
  extractHostname,
  extractPathname,
  formatStartedAt,
} from "@/client/features/audit/shared";
import { AuditStatusLabel, errorText } from "@/client/features/audit/display";

type AuditHistory = Awaited<ReturnType<typeof getAuditHistory>>;
type AuditRow = AuditHistory[number];

/** Past and running audits of this project, newest first. */
export function AuditsPanel({
  projectId,
  historyQuery,
  onDelete,
}: {
  projectId: string;
  historyQuery: UseQueryResult<AuditHistory>;
  onDelete: (auditId: string) => void;
}) {
  const readOnly = useReadOnly();
  const navigate = useNavigate();
  const [deleting, setDeleting] = useState<AuditRow | null>(null);

  if (historyQuery.isError) {
    return (
      <section className="o-panel o-thick o-cast">
        <SectionMessage
          icon={WarningIcon}
          tone="bad"
          title="Couldn't load your audits"
          actions={
            <button
              type="button"
              className="o-btn o-btn-secondary o-sm"
              disabled={historyQuery.isFetching}
              onClick={() => void historyQuery.refetch()}
            >
              {historyQuery.isFetching ? (
                <Spinner size="xs" />
              ) : (
                <ArrowClockwiseIcon aria-hidden />
              )}
              Try again
            </button>
          }
        >
          {errorText(
            historyQuery.error,
            "Something went wrong. Try again in a moment.",
          )}
        </SectionMessage>
      </section>
    );
  }

  // Loading is the table itself with ghost rows (DataGrid `loading`).
  const loading = historyQuery.isPending;
  const audits = historyQuery.data ?? [];
  if (!loading && audits.length === 0)
    return readOnly ? (
      <section className="o-panel o-thick o-cast">
        <SectionMessage title="No site audits yet" size="page" />
      </section>
    ) : (
      <FirstAudit />
    );

  const columns: GridColumn<AuditRow>[] = [
    {
      id: "site",
      header: "Site",
      // Small enough that Site, Status and the row actions fit at 390px.
      width: "minmax(140px, 1fr)",
      cell: (audit) => {
        const path = extractPathname(audit.startUrl);
        return (
          <span className="o-audit-origin">
            <span className="o-site" title={audit.startUrl}>
              <b>{extractHostname(audit.startUrl)}</b>
              {path && path !== "/" ? <span>{path}</span> : null}
            </span>
            {audit.trigger === AuditTrigger.Scheduled ? (
              <span className="o-badge">Scheduled</span>
            ) : null}
          </span>
        );
      },
    },
    {
      id: "status",
      header: "Status",
      width: "120px",
      cell: (audit) => <AuditStatusLabel status={audit.status} />,
    },
    {
      id: "pages",
      header: "Pages",
      width: "112px",
      align: "end",
      hideBelow: 460,
      cell: (audit) =>
        audit.status === AuditStatus.Running ? (
          <span className="o-tnum">
            {fmtInt(audit.pagesCrawled)}
            <span className="o-of"> / {fmtInt(audit.pagesTotal)}</span>
          </span>
        ) : (
          fmtInt(audit.pagesTotal || audit.pagesCrawled)
        ),
    },
    {
      id: "lighthouse",
      header: "Lighthouse",
      help: "Whether the audit ran Lighthouse checks",
      width: "112px",
      hideBelow: 640,
      cell: (audit) => <YesNo value={audit.ranLighthouse} />,
    },
    {
      id: "javascript",
      header: "Render JavaScript",
      help: "Whether the audit loaded pages in a browser to run their JavaScript",
      width: "148px",
      hideBelow: 720,
      cell: (audit) => <YesNo value={audit.renderedJavaScript} />,
    },
    {
      id: "started",
      header: "Started",
      width: "156px",
      align: "end",
      hideBelow: 520,
      cell: (audit) => (
        <span className="o-muted-cell o-tnum">
          {formatStartedAt(audit.startedAt)}
        </span>
      ),
    },
  ];

  return (
    <section
      className="o-panel o-results o-thick o-cast"
      aria-labelledby="audits-title"
    >
      <PanelHead
        id="audits-title"
        title="Audits"
        count={loading ? undefined : fmtInt(audits.length)}
      />
      <DataGrid
        label="Audits"
        columns={columns}
        rows={audits}
        getRowId={(audit) => audit.id}
        loading={loading}
        onRowOpen={(audit) =>
          void navigate({
            to: "/p/$projectId/audit",
            params: { projectId },
            search: { auditId: audit.id, tab: "issues" },
          })
        }
        actionsWidth="76px"
        rowActions={(audit) => (
          <>
            {!readOnly && (
              <button
                type="button"
                className="o-btn o-btn-quiet o-sm o-icon-btn"
                aria-label={`Delete the audit of ${extractHostname(audit.startUrl)}`}
                title="Delete audit"
                onClick={() => setDeleting(audit)}
              >
                <TrashIcon aria-hidden />
              </button>
            )}
            {/* Rows open the audit, so they show it like the tracker lists. */}
            <CaretRightIcon className="o-row-chev" aria-hidden />
          </>
        )}
      />
      <DeleteDialog
        audit={deleting}
        onClose={() => setDeleting(null)}
        onConfirm={(audit) => {
          onDelete(audit.id);
          setDeleting(null);
        }}
      />
    </section>
  );
}

function DeleteDialog({
  audit,
  onClose,
  onConfirm,
}: {
  audit: AuditRow | null;
  onClose: () => void;
  onConfirm: (audit: AuditRow) => void;
}) {
  if (!audit) return null;
  return (
    <ConfirmAction
      title="Delete this audit?"
      confirmLabel="Delete audit"
      onClose={onClose}
      onConfirm={() => onConfirm(audit)}
    >
      {audit.status === AuditStatus.Running
        ? `The audit of ${extractHostname(audit.startUrl)} stops, and what it has found so far is deleted.`
        : `The report for ${extractHostname(audit.startUrl)} from ${formatStartedAt(audit.startedAt)} is deleted for good.`}
    </ConfirmAction>
  );
}

const CHECKS = [
  {
    icon: LinkBreakIcon,
    title: "Broken pages and links",
    text: "Error pages, broken internal links, and redirect chains and loops.",
  },
  {
    icon: TextTIcon,
    title: "Titles and descriptions",
    text: "Missing, duplicate, too long or too short, page by page.",
  },
  {
    icon: FileMagnifyingGlassIcon,
    title: "Indexing",
    text: "Noindex pages, canonical conflicts, orphan pages and pages buried deep.",
  },
  {
    icon: ScanIcon,
    title: "Content",
    text: "Thin and duplicate pages, heading order, images without alt text.",
  },
  {
    icon: GaugeIcon,
    title: "Speed",
    text: "Slow responses, and Lighthouse scores when you turn them on.",
  },
];

/** Before the first audit: what one finds. The bar above is the action. */
function FirstAudit() {
  return (
    <section
      className="o-panel o-thick o-cast o-first"
      aria-labelledby="first-title"
    >
      <div className="o-sub-head">
        <h2 className="o-sub-title" id="first-title">
          What an audit checks
        </h2>
      </div>
      <ul className="o-checks">
        {CHECKS.map((check) => (
          <li key={check.title}>
            <check.icon aria-hidden />
            <b>{check.title}</b>
            <span>{check.text}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function YesNo({ value }: { value: boolean }) {
  return value ? "Yes" : <span className="o-muted-cell">No</span>;
}
