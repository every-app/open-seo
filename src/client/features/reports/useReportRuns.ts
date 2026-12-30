import { useEffect } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { useCreditBalance } from "@/client/features/billing/useCreditBalance";
import { billingAccountQueryOptions } from "@/client/features/billing/billingAccountQuery";
import {
  getErrorCode,
  getStandardErrorMessage,
} from "@/client/lib/error-messages";
import { isHostedClientAuthMode } from "@/lib/auth-mode";
import {
  generateReport,
  listReportRuns,
  stopReport,
} from "@/serverFunctions/reportRuns";
import { reportRunLimit, type ReportChoice } from "@/types/schemas/reportRuns";
import { TurnStatus } from "@/types/schemas/agent";
import { reportsQueryKey } from "./shared";

export function useReportRuns(projectId: string) {
  const client = useQueryClient();
  const hosted = isHostedClientAuthMode();
  const { accountQuery, isFreePlan, isOutOfCredits, isPausedByBudget } =
    useCreditBalance(hosted);
  const limit = reportRunLimit(hosted && isFreePlan);
  const limitMessage =
    limit === 1
      ? "A report is already running. The free plan allows one at a time across all projects and workspace members."
      : "Five reports are already running across your workspace. Reports for other projects and members count toward this limit.";
  const blocked =
    hosted && !!accountQuery.data && (isOutOfCredits || isPausedByBudget);
  const queryKey = ["reportRuns", projectId];
  const query = useQuery({
    queryKey,
    queryFn: () => listReportRuns({ data: { projectId } }),
    staleTime: 0,
    refetchInterval: ({ state }) => (state.data?.activeCount ? 3000 : false),
  });
  const refresh = () => client.invalidateQueries({ queryKey });
  const closed = () => {
    void refresh();
    void client.invalidateQueries({ queryKey: reportsQueryKey(projectId) });
    if (hosted)
      void client.invalidateQueries({
        queryKey: billingAccountQueryOptions().queryKey,
      });
  };
  const start = useMutation({
    meta: { errorToast: false },
    retry: false,
    mutationFn: async (choice: ReportChoice) => {
      const response = await generateReport({ data: { projectId, choice } });
      // Keep the request alive for self-hosted Workers. Status and the actual
      // saved document always come from the server, including after a reload.
      void response.body?.pipeTo(new WritableStream()).then(closed, closed);
    },
    onError: (error) =>
      toast.error(
        getErrorCode(error) === "CONFLICT"
          ? limitMessage
          : getStandardErrorMessage(error),
      ),
    onSettled: refresh,
  });
  const stop = useMutation({
    mutationFn: (id: string) => stopReport({ data: { projectId, id } }),
    onSettled: refresh,
  });
  const runs = query.data?.runs ?? [];
  // A run may have finished between the list read and a return to Reports.
  // Refresh on a changed set of receipts, never on every heartbeat.
  const completed = runs
    .filter((run) => run.status === TurnStatus.Complete)
    .map((run) => run.id)
    .join();
  useEffect(() => {
    if (!completed) return;
    void client.invalidateQueries({ queryKey: reportsQueryKey(projectId) });
    if (hosted)
      void client.invalidateQueries({
        queryKey: billingAccountQueryOptions().queryKey,
      });
  }, [client, projectId, completed, hosted]);
  const full = (query.data?.activeCount ?? 0) >= limit;
  return {
    query,
    runs,
    start,
    stop,
    blocked,
    limitMessage: full ? limitMessage : null,
    disabled:
      query.isPending ||
      query.isError ||
      (hosted && accountQuery.isPending) ||
      start.isPending ||
      blocked ||
      full,
  };
}
