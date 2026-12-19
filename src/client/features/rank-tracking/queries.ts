import { queryOptions } from "@tanstack/react-query";
import {
  getRankTrackingConfigs,
  getRankTrackingConfigSummaries,
} from "@/serverFunctions/rank-tracking";

export function rankSummariesQueryOptions(projectId: string) {
  return queryOptions({
    queryKey: ["rankTrackingConfigSummaries", projectId],
    queryFn: () => getRankTrackingConfigSummaries({ data: { projectId } }),
  });
}

export function rankConfigsQueryOptions(projectId: string) {
  return queryOptions({
    queryKey: ["rankTrackingConfigs", projectId],
    queryFn: () => getRankTrackingConfigs({ data: { projectId } }),
  });
}
