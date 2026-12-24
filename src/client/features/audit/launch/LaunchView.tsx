import { useReadOnly } from "@/client/features/team/readOnly";
import { ConfigureAuditSchedule } from "../AuditScheduleDialog";
import { AuditScheduleSummary } from "../AuditScheduleSummary";
import { useRef } from "react";
import {
  ConfirmAction,
  fmtInt,
  PageFrame,
  PageHead,
  usePageShortcuts,
} from "@/client/components/optic";
import { AuditsPanel } from "@/client/features/audit/launch/AuditsPanel";
import { LaunchBar } from "@/client/features/audit/launch/LaunchBar";
import { useLaunchController } from "@/client/features/audit/launch/useLaunchController";
import { useHostedPlanGate } from "@/client/features/billing/HostedPlanGate";
import { isHostedClientAuthMode } from "@/lib/auth-mode";
import {
  RENDERING_COST_NOTE,
  renderingCostText,
} from "@/shared/audit-rendering";

type LaunchViewProps = {
  projectId: string;
  initialUrl: string;
  onAuditStarted: (auditId: string) => void;
};

/** The Site Audit home: start an audit, and the audits run so far. */
export function LaunchView({
  projectId,
  initialUrl,
  onAuditStarted,
}: LaunchViewProps) {
  // The plan only sets the page limit, so the form stays usable while the
  // plan loads. The server enforces the limit regardless.
  const readOnly = useReadOnly();
  const isFreePlan = useHostedPlanGate() === "free";
  const controller = useLaunchController({
    projectId,
    initialUrl,
    isFreePlan,
    onAuditStarted,
  });
  const inputRef = useRef<HTMLInputElement>(null);
  usePageShortcuts({ "/": () => inputRef.current?.focus() });

  return (
    <div className="o-area-audit">
      <PageFrame
        head={
          <PageHead
            title="Site Audit"
            actions={
              !readOnly && <ConfigureAuditSchedule projectId={projectId} />
            }
            description="Crawl a site for broken pages, weak titles and pages search engines can't index, then fix the worst first."
          />
        }
        band={
          !readOnly && <LaunchBar controller={controller} inputRef={inputRef} />
        }
      >
        {!readOnly && (
          <AuditScheduleSummary projectId={projectId} controller={controller} />
        )}
        <AuditsPanel
          projectId={projectId}
          historyQuery={controller.historyQuery}
          onDelete={controller.deleteAudit}
        />
      </PageFrame>
      <LargeCrawlDialog
        pages={controller.largeCrawlPages}
        renderJavaScript={controller.renderJavaScript}
        onConfirm={controller.confirmLargeCrawl}
        onClose={controller.cancelLargeCrawl}
      />
    </div>
  );
}

function LargeCrawlDialog({
  pages,
  renderJavaScript,
  onConfirm,
  onClose,
}: {
  pages: number | null;
  renderJavaScript: boolean;
  onConfirm: () => void;
  onClose: () => void;
}) {
  // Only hosted plans pay for rendering, so only they see a price.
  const priced = renderJavaScript && isHostedClientAuthMode();
  if (pages == null) return null;
  const pageCount = fmtInt(pages);
  return (
    <ConfirmAction
      className="o-area-audit-pop"
      title={
        priced
          ? `Render up to ${pageCount} pages?`
          : `Crawl up to ${pageCount} pages?`
      }
      confirmLabel="Start audit"
      tone="default"
      onClose={onClose}
      onConfirm={onConfirm}
      extra={
        priced ? (
          <p className="o-dialog-body o-dialog-cost">
            {renderingCostText(pages)}
          </p>
        ) : null
      }
    >
      {priced
        ? `${RENDERING_COST_NOTE} Rendered audits can take longer than regular audits.`
        : "A large audit can take a while. It keeps running if you leave this page."}
    </ConfirmAction>
  );
}
