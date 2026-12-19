import { toast } from "sonner";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { getStandardErrorMessage } from "@/client/lib/error-messages";
import { Btn, GlassDialog } from "@/client/components/optic";
import {
  getGoogleAccountRemovalImpact,
  removeGoogleAccount,
} from "@/serverFunctions/googleAccounts";

export function GoogleAccountRemovalDialog({
  provider,
  accountId,
  label,
  onClose,
  onRemoved,
}: {
  provider: "gsc" | "ga4";
  accountId: string;
  label: string;
  onClose: () => void;
  onRemoved: () => void;
}) {
  const queryClient = useQueryClient();
  const impact = useQuery({
    queryKey: ["googleAccountRemovalImpact", provider, accountId],
    queryFn: () =>
      getGoogleAccountRemovalImpact({ data: { provider, accountId } }),
    staleTime: 0,
    gcTime: 0,
  });
  const removal = useMutation({
    meta: { errorToast: false },
    mutationFn: () =>
      removeGoogleAccount({ data: { provider, accountId, confirmed: true } }),
    onSuccess: async () => {
      const keys =
        provider === "gsc"
          ? [
              "gscConnection",
              "gscSites",
              "gscGrantStatus",
              "searchPerformance",
              "searchPerformanceOpportunities",
              "searchPerformanceTable",
              "dashboardGscReport",
              "dashboardGscOpportunities",
              "dashboardActivation",
              "seoWrapped",
            ]
          : [
              "ga4Connection",
              "ga4Properties",
              "analyticsSources",
              "dashboardAnalyticsReport",
              "dashboardActivation",
            ];
      await Promise.all(
        keys.map((key) => queryClient.invalidateQueries({ queryKey: [key] })),
      );
      toast.success("Google account removed");
      onRemoved();
    },
  });
  const name = provider === "gsc" ? "Search Console" : "Google Analytics";
  return (
    <GlassDialog
      size="sm"
      title="Remove Google account?"
      description={
        <>
          This removes the account’s {name} connection from OpenSEO. You can
          reconnect it anytime.
        </>
      }
      busy={removal.isPending}
      onClose={onClose}
      actions={
        <>
          <Btn variant="quiet" disabled={removal.isPending} onClick={onClose}>
            Cancel
          </Btn>
          <Btn
            variant="destroy"
            disabled={
              !impact.isSuccess || impact.isFetching || removal.isPending
            }
            onClick={() => removal.mutate()}
          >
            {removal.isPending ? "Removing…" : "Remove account"}
          </Btn>
        </>
      }
    >
      <div className="space-y-3 text-sm">
        <p className="break-all font-medium">{label}</p>
        {impact.isPending ? (
          <p role="status" className="text-muted-foreground">
            Checking connected projects…
          </p>
        ) : impact.isError ? (
          <div role="alert" className="flex flex-wrap items-center gap-2">
            <p className="text-destructive">
              Couldn't check connected projects.
            </p>
            <Btn
              variant="quiet"
              size="sm"
              onClick={() => void impact.refetch()}
            >
              Try again
            </Btn>
          </div>
        ) : impact.data.projectCount > 0 ? (
          <p className="font-medium">
            This will also disconnect {name} from {impact.data.projectCount}{" "}
            project{impact.data.projectCount === 1 ? "" : "s"}.
          </p>
        ) : (
          <p className="text-muted-foreground">No projects will be affected.</p>
        )}
        {removal.isError ? (
          <p role="alert" className="text-destructive">
            {getStandardErrorMessage(removal.error)}
          </p>
        ) : null}
      </div>
    </GlassDialog>
  );
}
