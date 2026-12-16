import { queryOptions } from "@tanstack/react-query";
import {
  getLocalTracker,
  listLocalTrackers,
} from "@/serverFunctions/local-seo";
import { getErrorCode } from "@/client/lib/error-messages";

export function localTrackersQueryOptions(projectId: string) {
  return queryOptions({
    queryKey: ["localSeo", projectId, "trackers"],
    queryFn: () => listLocalTrackers({ data: { projectId } }),
  });
}

export function localTrackerQueryOptions(projectId: string, trackerId: string) {
  return queryOptions({
    queryKey: ["localSeo", projectId, "tracker", trackerId],
    queryFn: () => getLocalTracker({ data: { projectId, trackerId } }),
    // A business that isn't in this project won't appear on a retry.
    retry: (failures, error) =>
      getErrorCode(error) !== "VALIDATION_ERROR" && failures < 3,
  });
}
