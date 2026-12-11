import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useCallback } from "react";
import { z } from "zod";
import { auditSearchSchema } from "@/types/schemas/audit";
import { LaunchView } from "@/client/features/audit/launch/LaunchView";
import { AuditDetail } from "@/client/features/audit/AuditDetail";
import { pageHead } from "@/client/lib/pageHead";

// The open issue type (or `page:<url>`) on the report, so a link can share it.
const searchSchema = auditSearchSchema.extend({
  issue: z.string().max(2100).optional().catch(undefined),
});

export const Route = createFileRoute("/_app/p/$projectId/audit/")({
  head: () => pageHead("Site Audit"),
  validateSearch: searchSchema,
  component: SiteAuditPage,
});

function SiteAuditPage() {
  const { projectId } = Route.useParams();
  const { auditId, tab, url, issue } = Route.useSearch();
  const navigate = useNavigate({ from: Route.fullPath });

  const setSearchParams = useCallback(
    (updates: Record<string, string | undefined>) => {
      void navigate({
        search: (prev) => ({ ...prev, ...updates }),
        replace: true,
      });
    },
    [navigate],
  );

  if (!auditId) {
    return (
      <LaunchView
        projectId={projectId}
        initialUrl={url ?? ""}
        onAuditStarted={(id) =>
          setSearchParams({ auditId: id, url: undefined, issue: undefined })
        }
      />
    );
  }

  return (
    <AuditDetail
      projectId={projectId}
      auditId={auditId}
      tab={tab}
      issue={issue}
      onTabChange={(nextTab) => setSearchParams({ tab: nextTab })}
      onIssueChange={(next) => setSearchParams({ issue: next })}
    />
  );
}
