import { keywordLimitMessage } from "@/shared/rank-tracking";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { captureClientEvent } from "@/client/lib/posthog";
import { removeTrackingKeywords } from "@/serverFunctions/rank-tracking";
import type { AddKeywordsResult } from "./AddKeywordsDialog";
export function useRemoveKeywords(
  projectId: string,
  configId: string,
  onDone: () => void,
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (keywordIds: string[]) =>
      removeTrackingKeywords({ data: { projectId, configId, keywordIds } }),
    onSuccess: (result) => {
      onDone();
      void queryClient.invalidateQueries({
        queryKey: ["rankTrackingResults", projectId, configId],
      });
      void queryClient.invalidateQueries({
        queryKey: ["rankTrackingCostEstimate", projectId, configId],
      });
      toast.success(
        `${result.removed} keyword${result.removed !== 1 ? "s" : ""} removed`,
      );
    },
  });
}

/** After keywords are added: refresh, then say what happens next. */
export function useKeywordsAdded(
  projectId: string,
  configId: string,
  paid: boolean,
  onDone: () => void,
) {
  const queryClient = useQueryClient();
  return (result: AddKeywordsResult) => {
    for (const key of [
      "rankTrackingCostEstimate",
      "rankTrackingResults",
      "rankTrackingLatestRun",
    ]) {
      void queryClient.invalidateQueries({
        queryKey: [key, projectId, configId],
      });
    }
    onDone();
    captureClientEvent("rank_tracking:keywords_add");
    if (result.added > 0 || !result.overLimit) {
      toast.success(
        `${result.added} keyword${result.added !== 1 ? "s" : ""} added`,
      );
    }
    if (result.overLimit) {
      const { notAdded, limit } = result.overLimit;
      toast.warning(
        `${notAdded} keyword${notAdded !== 1 ? "s" : ""} not added. ${keywordLimitMessage(limit)}`,
      );
    }
    if (result.checkScheduledSoon) {
      toast.info("The scheduled check within the hour covers these keywords");
    } else if (!result.checkTriggered && result.added > 0 && paid) {
      toast.info("Use “Check now” to check these keywords");
    }
  };
}
