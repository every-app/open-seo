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
  type DataforseoApiResponse,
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
const INTERACTIVE_TIMEOUT_MS = 300_000;

/**
 * Open Autumn hold for a Cloro batch. Cloro charges credits only
 * when a task reaches COMPLETED (0 on FAILED), so the hold stays open from
 * submission until workflow collection finishes and settles on terminal
 * `creditsCharged`.
 */
export interface CloroCreditHold {
  hold: UsageCreditHold;
  path: string[];
  creditFeature: "rank_tracking" | "ai_prompt_responses";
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

interface LiveCall<T> {
  estimatedUsd: number;
  fetch: (timeoutMs: number) => Promise<DataforseoApiResponse<T>>;
  onBilled?: (costUsd: number) => void;
}

/** Settle each paid answer independently, even when a sibling call stalls. */
export async function fetchCloroLiveBatch<T>(
  customer: BillingCustomerContext,
  creditFeature: "keyword_research" | "ai_prompt_responses",
  calls: LiveCall<T>[],
): Promise<PromiseSettledResult<T>[]> {
  if (!calls.length) return [];
  const billingCustomer = (await isHostedServerAuthMode())
    ? await getOrCreateOrganizationCustomer(customer)
    : null;
  return Promise.allSettled(
    calls.map((call) =>
      inDataforseoSlot(async () => {
        if (!billingCustomer)
          return (await call.fetch(INTERACTIVE_TIMEOUT_MS)).data;
        return fetchMeteredCloroCall(
          customer,
          billingCustomer.id,
          creditFeature,
          call,
        );
      }),
    ),
  );
}

async function fetchMeteredCloroCall<T>(
  customer: BillingCustomerContext,
  customerId: string,
  creditFeature: "keyword_research" | "ai_prompt_responses",
  call: LiveCall<T>,
) {
  const estimatedCredits = creditsForProviderUsd(call.estimatedUsd);
  const { holds, refusedCalls } = await timeSearch(
    "credits",
    creditFeature,
    () =>
      reserveUsageCredits({
        customer,
        customerId,
        callCredits: [estimatedCredits],
        creditFeature,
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
        const response = await call.fetch(INTERACTIVE_TIMEOUT_MS);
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
      } finally {
        if (billed) call.onBilled?.(billed.costUsd);
      }
    })(),
    () =>
      settleUsageCredits({
        customer,
        hold,
        creditFeature,
        provider: "cloro",
        costs: billed ? [billed] : [],
      }),
  );
}

export async function fetchCloroLiveSerpsBatch(
  customer: BillingCustomerContext,
  queries: SerpQuery[],
  onBilled?: (costUsd: number) => void,
): Promise<PromiseSettledResult<SerpLiveItem[]>[]> {
  return fetchCloroLiveBatch(
    customer,
    "keyword_research",
    queries.map((query) => ({
      estimatedUsd: cloroGoogleSyncUsd(query.depth ?? SERP_ANALYSIS_DEPTH),
      fetch: (timeoutMs) => fetchCloroLiveSerp(query, timeoutMs),
      onBilled,
    })),
  );
}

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
  const { tasks, hold } = await postCloroOnHold(
    customer,
    "rank_tracking",
    input.tasks.length * cloroGoogleAsyncUsd(input.depth),
    () => postCloroRankCheckTasks(input),
  );
  return {
    tasks: hold
      ? tasks.map((task) => ({ ...task, holdLockId: hold.hold.lockId }))
      : tasks,
    hold,
  };
}

/** Hold one batch until the workflow knows which tasks actually completed. */
export async function postCloroOnHold<T>(
  customer: BillingCustomerContext,
  creditFeature: CloroCreditHold["creditFeature"],
  estimatedUsd: number,
  post: () => Promise<DataforseoApiResponse<T[]>>,
): Promise<{ tasks: T[]; hold: CloroCreditHold | null }> {
  if (!(await isHostedServerAuthMode()))
    return { tasks: (await inDataforseoSlot(post)).data, hold: null };

  const billingCustomer = await getOrCreateOrganizationCustomer(customer);
  const estimatedCredits = creditsForProviderUsd(estimatedUsd);
  const { holds, refusedCalls } = await reserveUsageCredits({
    customer,
    customerId: billingCustomer.id,
    callCredits: [estimatedCredits],
    creditFeature,
    provider: "cloro",
    ttlMs: AI_TRACKING_HOLD_TTL_MS,
  });
  const hold = holds[0];
  if (!hold || refusedCalls.includes(0)) {
    throw new AppError("INSUFFICIENT_CREDITS");
  }

  try {
    const response = await inDataforseoSlot(post);
    if (response.data.length === 0) {
      await settleUsageCredits({
        customer,
        hold,
        creditFeature,
        provider: "cloro",
        costs: [],
      });
      return { tasks: [], hold: null };
    }
    return {
      tasks: response.data,
      hold: {
        hold,
        path: response.billing.path,
        creditFeature,
      },
    };
  } catch (error) {
    await settleUsageCredits({
      customer,
      hold,
      creditFeature,
      provider: "cloro",
      costs: [],
    });
    throw error;
  }
}
