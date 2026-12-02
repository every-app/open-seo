import type { QueryClient } from "@tanstack/react-query";

export function rankMeasurementQueryKeys(projectId: string, configId: string) {
  return [
    ["rankTrackingResults", projectId, configId],
    ["rankConfigTrend", projectId, configId],
    ["rankPositionMatrix", projectId, configId],
    ["rankKeywordHistory", projectId, configId],
  ];
}

export function refreshSavedRankTracker(
  queryClient: QueryClient,
  projectId: string,
  configId: string,
) {
  // Clear previous positions before a refreshed config can relabel them.
  for (const queryKey of rankMeasurementQueryKeys(projectId, configId)) {
    void queryClient.resetQueries({ queryKey });
  }
  void queryClient.invalidateQueries({
    queryKey: ["rankTrackingLatestRun", projectId, configId],
  });
  void queryClient.invalidateQueries({
    queryKey: ["rankTrackingConfigs", projectId],
  });
  void queryClient.invalidateQueries({
    queryKey: ["rankTrackingConfigSummaries", projectId],
  });
}
