import { useReadOnly } from "@/client/features/team/readOnly";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  getErrorCode,
  getStandardErrorMessage,
} from "@/client/lib/error-messages";
import { captureClientEvent } from "@/client/lib/posthog";
import type { RankTrackingConfig } from "@/types/schemas/rank-tracking";
import {
  estimateRankCheckCost,
  triggerRankCheck,
} from "@/serverFunctions/rank-tracking";

export function useRankCheckTrigger({
  config,
  isRunning,
  resultsCount,
  resultsUpdatedAt,
  projectId,
}: {
  config: RankTrackingConfig;
  isRunning: boolean;
  resultsCount?: number;
  resultsUpdatedAt: number;
  projectId: string;
}) {
  const queryClient = useQueryClient();
  const configId = config.id;
  const [dialogOpen, setDialogOpen] = useState(false);
  const readOnly = useReadOnly();
  const estimate = useQuery({
    enabled: !readOnly,
    queryKey: [
      "rankTrackingCostEstimate",
      projectId,
      configId,
      config.lastCheckedAt,
      config.devices,
      config.serpDepth,
    ],
    queryFn: () => estimateRankCheckCost({ data: { projectId, configId } }),
    retry: false,
    refetchOnWindowFocus: !dialogOpen,
  });
  // Join an in-flight quote instead of cancelling it when the dialog opens.
  const refreshEstimate = () => void estimate.refetch({ cancelRefetch: false });
  // A failed refresh keeps the last successful response in either cache.
  const keywordCount =
    estimate.data && estimate.dataUpdatedAt >= resultsUpdatedAt
      ? estimate.data.keywordCount
      : (resultsCount ?? 0);
  const costEstimate =
    estimate.data?.keywordCount === keywordCount ? estimate.data : undefined;
  const quote =
    estimate.isSuccess && estimate.fetchStatus === "idle"
      ? costEstimate
      : undefined;

  const triggerMutation = useMutation({
    mutationFn: (maxCostCredits: number) =>
      triggerRankCheck({
        data: {
          projectId,
          configId,
          maxCostCredits,
        },
      }),
    onError: (error) => {
      if (getErrorCode(error) === "VALIDATION_ERROR") {
        toast.error("The price changed. Review the new estimate.");
        refreshEstimate();
        return;
      }
      toast.error(getStandardErrorMessage(error));
    },
    onSuccess: (result) => {
      setDialogOpen(false);
      void queryClient.invalidateQueries({
        queryKey: ["rankTrackingLatestRun", projectId, configId],
      });
      if (!result.ok) {
        toast.info("A rank check is already running");
        return;
      }

      captureClientEvent("rank_tracking:check_trigger");
      toast.success("Rank check started");
    },
  });

  return {
    keywordCount,
    costEstimate,
    dialogOpen,
    quote,
    estimating: estimate.isFetching,
    requestCheck: () => {
      setDialogOpen(true);
      refreshEstimate();
    },
    closeDialog: () => setDialogOpen(false),
    retryEstimate: refreshEstimate,
    startCheck: () => {
      if (!quote?.keywordCount || triggerMutation.isPending || isRunning)
        return;
      triggerMutation.mutate(quote.costCredits);
    },
    isPending: triggerMutation.isPending,
    isBusy: isRunning || triggerMutation.isPending,
  };
}
