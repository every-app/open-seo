import type { BillingCustomerContext } from "@/server/billing/subscription";
import {
  meterProviderCalls,
  postSearchBatch,
  settleSearchHold,
  type SearchHold,
} from "@/server/billing/search";
import {
  cloroGoogleAsyncUsd,
  cloroGoogleSyncUsd,
  fetchCloroLiveSerp,
  postCloroRankCheckTasks,
} from "@/server/lib/cloro/serp";
import { inDataforseoSlot } from "@/server/lib/dataforseo/request-slots";
import {
  SERP_ANALYSIS_DEPTH,
  type PostedRankCheckTask,
  type RankCheckPostInput,
  type SerpQuery,
} from "@/server/lib/dataforseo/serp";

// Cloro's synchronous monitor can retry internally for up to five minutes.
export const CLORO_INTERACTIVE_TIMEOUT_MS = 300_000;

export type CloroCreditHold = Pick<
  SearchHold,
  "hold" | "creditFeature" | "path"
>;

export async function fetchCloroLiveSerpsBatch(
  customer: BillingCustomerContext,
  queries: SerpQuery[],
  onBilled?: (costUsd: number) => void,
) {
  // Interactive searches may each take five minutes. Reserve only when a
  // connection is available, and settle each result even if a sibling stalls.
  return Promise.allSettled(
    queries.map((query) =>
      inDataforseoSlot(async () => {
        const [result] = await meterProviderCalls(
          { customer, provider: "cloro", creditFeature: "keyword_research" },
          [
            {
              estimatedUsd: cloroGoogleSyncUsd(
                query.depth ?? SERP_ANALYSIS_DEPTH,
              ),
              execute: () =>
                fetchCloroLiveSerp(query, {
                  timeoutMs: CLORO_INTERACTIVE_TIMEOUT_MS,
                }),
            },
          ],
          onBilled,
        );
        if (result.status === "rejected") throw result.reason;
        return result.value;
      }),
    ),
  );
}

export async function postCloroRankCheckTasksOnHold(
  customer: BillingCustomerContext,
  input: RankCheckPostInput,
): Promise<{ tasks: PostedRankCheckTask[]; hold: CloroCreditHold | null }> {
  const { tasks, hold } = await postSearchBatch({
    customer,
    provider: "cloro",
    creditFeature: "rank_tracking",
    estimatedUsd: input.tasks.length * cloroGoogleAsyncUsd(input.depth),
    execute: () => inDataforseoSlot(() => postCloroRankCheckTasks(input)),
  });
  return {
    tasks: hold
      ? tasks.map((task) => ({ ...task, holdLockId: hold.hold.lockId }))
      : tasks,
    hold,
  };
}

export function settleCloroHold(
  customer: BillingCustomerContext,
  hold: CloroCreditHold,
  costs: number[],
) {
  // Older rank workflow checkpoints predate the provider field.
  return settleSearchHold(customer, { ...hold, provider: "cloro" }, costs);
}
