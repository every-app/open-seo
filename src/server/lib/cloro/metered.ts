import {
  getOrCreateOrganizationCustomer,
  reserveUsageCredits,
  settleUsageCredits,
  type BillingCustomerContext,
  type UsageCreditHold,
} from "@/server/billing/subscription";
import {
  cloroGoogleAsyncUsd,
  cloroGoogleSyncUsd,
  fetchCloroLiveSerp,
  postCloroRankCheckTasks,
} from "@/server/lib/cloro/serp";
import { AI_TRACKING_HOLD_TTL_MS } from "@/server/lib/dataforseo/ai-tracking-billing";
import {
  DataforseoChargedTaskError,
  type DataforseoApiCallCost,
} from "@/server/lib/dataforseo/envelope";
import {
  inDataforseoSlot,
  settleAfterCalls,
} from "@/server/lib/dataforseo/request-slots";
import {
  SERP_ANALYSIS_DEPTH,
  type PostedRankCheckTask,
  type RankCheckTaskInput,
  type SerpLiveItem,
  type SerpQuery,
} from "@/server/lib/dataforseo/serp";
import { AppError } from "@/server/lib/errors";
import { isHostedServerAuthMode } from "@/server/lib/runtime-env";
import { timeSearch } from "@/server/lib/searchTiming";
import { creditsForProviderUsd } from "@/shared/billing";

// Cloro retries synchronous searches internally for up to five minutes.
// Closing the connection earlier can lose a result we're still billed for.
// https://cloro.com/docs/guides/error-handling#retries-and-cancellation
const INTERACTIVE_SERP_TIMEOUT_MS = 300_000;

/**
 * Open Autumn hold for a Cloro rank-check batch. Cloro charges credits only
 * when a task reaches COMPLETED (0 on FAILED), so the hold stays open from
 * submission until workflow collection finishes and settles on terminal
 * `creditsCharged`.
 */
export interface CloroCreditHold {
  hold: UsageCreditHold;
  path: string[];
  creditFeature: "rank_tracking";
}

/**
 * Settles an open Cloro hold from the terminal billed USD costs of its tasks.
 * Summing before rounding matches the hold's batch calculation; 0 total cost
 * (all tasks failed or uncollected) releases the hold cleanly.
 */
export function settleCloroHold(
  customer: BillingCustomerContext,
  cloroHold: CloroCreditHold,
  costsUsd: number[],
): Promise<void> {
  const totalCostUsd = costsUsd.reduce((sum, cost) => sum + cost, 0);
  return settleUsageCredits({
    customer,
    hold: cloroHold.hold,
    creditFeature: cloroHold.creditFeature,
    provider: "cloro",
    costs:
      totalCostUsd > 0 ? [{ costUsd: totalCostUsd, path: cloroHold.path }] : [],
  });
}

/**
 * Runs one interactive Cloro live SERP call inside the shared Worker outbound
 * connection slot, holding estimated credits and settling THAT call's hold as
 * soon as it completes via `settleAfterCalls` (matching `meterDataforseoCall`).
 * Settling per call prevents a slow sibling query from delaying settlement of
 * calls that already returned billed results, and capping concurrency keeps
 * Worker connections free for Autumn and R2.
 */
async function fetchMeteredCloroLiveSerp(
  customer: BillingCustomerContext,
  billingCustomerId: string,
  query: SerpQuery,
): Promise<SerpLiveItem[]> {
  return inDataforseoSlot(async () => {
    const estimatedCredits = creditsForProviderUsd(
      cloroGoogleSyncUsd(query.depth ?? SERP_ANALYSIS_DEPTH),
    );
    const { holds, refusedCalls } = await timeSearch(
      "credits",
      "keyword_research",
      () =>
        reserveUsageCredits({
          customer,
          customerId: billingCustomerId,
          callCredits: [estimatedCredits],
          creditFeature: "keyword_research",
          provider: "cloro",
        }),
    );
    const hold = holds[0];
    if (!hold || refusedCalls.includes(0)) {
      throw new AppError("INSUFFICIENT_CREDITS");
    }

    let billed: DataforseoApiCallCost | null = null;
    return settleAfterCalls(
      (async () => {
        try {
          const response = await fetchCloroLiveSerp(
            query,
            INTERACTIVE_SERP_TIMEOUT_MS,
          );
          billed = response.billing;
          return response.data;
        } catch (error) {
          if (
            error instanceof DataforseoChargedTaskError &&
            error.billing.costUsd > 0
          ) {
            billed = error.billing;
          }
          throw error;
        }
      })(),
      () =>
        settleUsageCredits({
          customer,
          hold,
          creditFeature: "keyword_research",
          provider: "cloro",
          costs: billed ? [billed] : [],
        }),
    );
  });
}

/**
 * Runs a batch of interactive Cloro live SERP searches, settling each call's
 * Autumn hold independently as soon as that call completes.
 */
export async function fetchCloroLiveSerpsBatch(
  customer: BillingCustomerContext,
  queries: SerpQuery[],
): Promise<PromiseSettledResult<SerpLiveItem[]>[]> {
  if (queries.length === 0) return [];
  if (!(await isHostedServerAuthMode())) {
    return Promise.allSettled(
      queries.map(async (query) =>
        inDataforseoSlot(
          async () =>
            (await fetchCloroLiveSerp(query, INTERACTIVE_SERP_TIMEOUT_MS)).data,
        ),
      ),
    );
  }

  const billingCustomer = await getOrCreateOrganizationCustomer(customer);
  return Promise.allSettled(
    queries.map((query) =>
      fetchMeteredCloroLiveSerp(customer, billingCustomer.id, query),
    ),
  );
}

/**
 * Posts one batch of Cloro rank check tasks on an open Autumn hold (mirroring
 * postAiTrackingTasksOnHold). The workflow settles the hold once collection
 * finishes using the completed tasks' reported `creditsCharged`.
 */
export async function postCloroRankCheckTasksOnHold(
  customer: BillingCustomerContext,
  input: {
    tasks: RankCheckTaskInput[];
    locationCode: number;
    languageCode: string;
    locationName?: string;
    depth: number;
  },
): Promise<{ tasks: PostedRankCheckTask[]; hold: CloroCreditHold | null }> {
  if (!(await isHostedServerAuthMode())) {
    return {
      tasks: (await inDataforseoSlot(() => postCloroRankCheckTasks(input)))
        .data,
      hold: null,
    };
  }

  const billingCustomer = await getOrCreateOrganizationCustomer(customer);
  const estimatedCredits = creditsForProviderUsd(
    input.tasks.length * cloroGoogleAsyncUsd(input.depth),
  );
  const { holds, refusedCalls } = await reserveUsageCredits({
    customer,
    customerId: billingCustomer.id,
    callCredits: [estimatedCredits],
    creditFeature: "rank_tracking",
    provider: "cloro",
    ttlMs: AI_TRACKING_HOLD_TTL_MS,
  });
  const hold = holds[0];
  if (!hold || refusedCalls.includes(0)) {
    throw new AppError("INSUFFICIENT_CREDITS");
  }

  try {
    const response = await inDataforseoSlot(() =>
      postCloroRankCheckTasks(input),
    );
    if (response.data.length === 0) {
      await settleUsageCredits({
        customer,
        hold,
        creditFeature: "rank_tracking",
        provider: "cloro",
        costs: [],
      });
      return { tasks: [], hold: null };
    }
    return {
      tasks: response.data.map((task) => ({
        ...task,
        holdLockId: hold.lockId,
      })),
      hold: {
        hold,
        path: response.billing.path,
        creditFeature: "rank_tracking",
      },
    };
  } catch (error) {
    await settleUsageCredits({
      customer,
      hold,
      creditFeature: "rank_tracking",
      provider: "cloro",
      costs: [],
    });
    throw error;
  }
}
