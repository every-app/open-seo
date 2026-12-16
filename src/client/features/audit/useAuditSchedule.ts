import { useQuery, useQueryClient } from "@tanstack/react-query";
import { getAuditSchedule } from "@/serverFunctions/audit";

export type AuditScheduleData = Awaited<ReturnType<typeof getAuditSchedule>>;

export function scheduleRefresh(slot: string | null | undefined) {
  if (!slot) return false;
  // Browser timers overflow on a month-long delay. Recheck long waits daily.
  return Math.max(30_000, Math.min(Date.parse(slot) - Date.now(), 86_400_000));
}

export function useAuditSchedule(projectId: string) {
  const cache = useQueryClient();
  const key = ["audit-schedule", projectId];
  return useQuery({
    queryKey: key,
    queryFn: async () => {
      const previous = cache.getQueryData<AuditScheduleData>(key);
      const data = await getAuditSchedule({ data: { projectId } });
      if (
        previous &&
        data.schedule?.lastScheduledRunAt !==
          previous.schedule?.lastScheduledRunAt
      ) {
        void cache.invalidateQueries({
          queryKey: ["audit-history", projectId],
        });
      }
      return data;
    },
    refetchOnWindowFocus: "always",
    refetchInterval: (query) =>
      scheduleRefresh(query.state.data?.schedule?.nextRunAt),
  });
}
