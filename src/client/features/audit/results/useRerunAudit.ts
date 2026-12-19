import { toast } from "sonner";
import { useMutation } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import type { AuditResultsData } from "@/client/features/audit/results/types";
import { startAudit } from "@/serverFunctions/audit";

/**
 * Starts the audit again with the same URL, page limit, exclusions and
 * Lighthouse setting, then opens the new audit.
 */
export function useRerunAudit({
  projectId,
  audit,
  renderJavaScript,
}: {
  projectId: string;
  audit: AuditResultsData["audit"];
  renderJavaScript: boolean;
}) {
  const navigate = useNavigate();
  return useMutation({
    mutationFn: () =>
      startAudit({
        data: {
          projectId,
          startUrl: audit.startUrl,
          scope: audit.config.pathPrefix ? "subfolder" : "domain",
          maxPages: audit.config.maxPages,
          lighthouseStrategy: audit.config.lighthouseStrategy,
          renderJavaScript,
          excludePaths: audit.config.excludePaths,
        },
      }),
    onSuccess: (result) => {
      const open = () =>
        void navigate({
          to: "/p/$projectId/audit",
          params: { projectId },
          search: { auditId: result.auditId, tab: "issues" },
        });
      if (result.alreadyRunning)
        toast.info("A scheduled audit is running.", {
          action: { label: "View audit", onClick: open },
        });
      else open();
    },
  });
}
