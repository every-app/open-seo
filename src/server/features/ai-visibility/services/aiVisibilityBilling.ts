import { ChargeAt } from "@/server/billing/searchCharges";
import { settleSearchHold } from "@/server/billing/search";
import type { BillingCustomerContext } from "@/server/billing/subscription";
import type { PostedAiTrackingTask } from "@/server/lib/dataforseo";
import type { AiReservation } from "../providers/search";
import { AiVisibilityRepository as repo } from "../repositories/AiVisibilityRepository";

/** The same reservation can cover several posts of uncharged items. */
export type AiPostedHold = AiReservation & {
  tasks: PostedAiTrackingTask[];
};

/** Settle each reported charge once, independently of answer parsing or storage. */
export async function settleAiRun(
  runId: string,
  customer: BillingCustomerContext,
  holds: AiPostedHold[],
  taskCosts: Record<string, number> = {},
) {
  const legacy = holds.some((hold) => hold.postedCostUsd === undefined)
    ? await legacyDeliveredTasks(runId, holds)
    : undefined;
  for (const hold of holds) {
    const costs =
      hold.postedCostUsd === undefined
        ? hold.tasks
            .filter((task) => legacy?.has(task.taskId))
            .map(
              (task) =>
                taskCosts[task.taskId] ?? taskCosts[task.tag] ?? task.costUsd,
            )
        : reportedCosts(hold, hold.postedCostUsd, taskCosts);
    await settleSearchHold(customer, hold, costs);
  }
}

function reportedCosts(
  hold: AiPostedHold,
  postedCostUsd: number,
  taskCosts: Record<string, number>,
) {
  const costs = postedCostUsd > 0 ? [postedCostUsd] : [];
  if (hold.chargeAt === ChargeAt.Completion)
    for (const id of new Set(hold.tasks.map((task) => task.taskId)))
      if (taskCosts[id] > 0) costs.push(taskCosts[id]);
  return costs;
}

// Runs already in flight were quoted under the previous billing policy.
async function legacyDeliveredTasks(runId: string, holds: AiPostedHold[]) {
  const last = new Map(
    holds.flatMap(({ tasks }) =>
      tasks.map((task) => [task.tag, task.taskId] as const),
    ),
  );
  return new Set(
    (await repo.getObservations([runId]))
      .filter((row) => row.status === "completed")
      .map((row) => last.get(row.id)),
  );
}
