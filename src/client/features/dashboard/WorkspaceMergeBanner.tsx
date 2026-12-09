import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { WarningIcon } from "@phosphor-icons/react";
import { Spinner } from "@/client/components/optic";
import { usesBetterAuthClient } from "@/lib/auth-mode";
import {
  getWorkspaceMergeStatus,
  mergeLegacyWorkspaces,
} from "@/serverFunctions/workspace";

// Shown on self-hosted Cloudflare Access deployments that still have per-user
// workspaces from before the shared workspace existed. The server decides
// visibility (AUTH_MODE is a runtime var there); hosted builds skip the query
// entirely since the mode is known at build time.
export function WorkspaceMergeBanner() {
  const queryClient = useQueryClient();

  const statusQuery = useQuery({
    queryKey: ["workspaceMergeStatus"],
    queryFn: () => getWorkspaceMergeStatus(),
    enabled: !usesBetterAuthClient(),
  });

  const mergeMutation = useMutation({
    mutationFn: () => mergeLegacyWorkspaces(),
    onSuccess: ({ mergedWorkspaces }) => {
      toast.success(
        `Migrated ${mergedWorkspaces} organization${mergedWorkspaces === 1 ? "" : "s"} into the shared organization.`,
      );
      // The merge changes projects, connections, and the banner's own status —
      // refetch everything rather than enumerating keys.
      void queryClient.invalidateQueries();
    },
  });

  if (!statusQuery.data || statusQuery.data.legacyWorkspaceCount === 0) {
    return null;
  }

  return (
    <section
      className="o-panel o-thick o-cast o-dash-merge"
      role="region"
      aria-label="Shared workspace migration"
    >
      <span className="o-dash-merge-ic">
        <WarningIcon aria-hidden />
      </span>
      <div>
        <p>
          When self-hosting on Cloudflare, there was a bug where each user had
          their own workspace. It was intended for all users to be in one
          workspace. Clicking the button below will migrate everyone&apos;s
          previous work into this shared workspace.
        </p>
        <button
          type="button"
          className="o-btn o-btn-primary o-sm"
          disabled={mergeMutation.isPending}
          onClick={() => mergeMutation.mutate()}
        >
          {mergeMutation.isPending ? <Spinner size="xs" /> : null}
          {mergeMutation.isPending ? "Migrating…" : "Migrate organizations"}
        </button>
      </div>
    </section>
  );
}
