import {
  ChargedProviderError,
  type ProviderCallCost,
  type ProviderResponse,
} from "./providerResponse";
import type { CreditFeature } from "@/shared/billing-credit-features";
import { creditsForProviderUsd } from "@/shared/billing";
import { AppError } from "@/server/lib/errors";
import { isHostedServerAuthMode } from "@/server/lib/runtime-env";
import { timeSearch } from "@/server/lib/searchTiming";
import {
  DataforseoChargedTaskError,
  invalidFieldName,
} from "@/server/lib/dataforseo/envelope";
import { settleAfterCalls } from "@/server/lib/dataforseo/request-slots";
import {
  getOrCreateOrganizationCustomer,
  reserveUsageCredits,
  settleUsageCredits,
  type BillingCustomerContext,
  type UsageCreditHold,
} from "./subscription";
import {
  type ChargeAt,
  queuedChargeAt,
  type SearchProvider,
} from "./searchCharges";

interface Billing {
  customer: BillingCustomerContext;
  provider: SearchProvider | "moz";
  creditFeature: CreditFeature;
}

interface Call<T> {
  estimatedUsd: number;
  execute: () => Promise<ProviderResponse<T>>;
}

// Reserve estimates only. Paid calls return their actual USD cost or throw
// with a reported charge. An estimate never enters settlement.
async function reserve(billing: Billing, estimates: number[], ttlMs?: number) {
  return timeSearch("credits", billing.creditFeature, async () => {
    const { id } = await getOrCreateOrganizationCustomer(billing.customer);
    return reserveUsageCredits({
      ...billing,
      customerId: id,
      callCredits: estimates.map(creditsForProviderUsd),
      ttlMs,
    });
  });
}

export function reportedErrorChargeUsd(error: unknown): number {
  if (error instanceof ChargedProviderError && error.billing.costUsd > 0)
    return error.billing.costUsd;
  if (!(error instanceof AppError)) return 0;
  const cost = Number(error.details?.chargedUsd);
  return Number.isFinite(cost) && cost > 0 ? cost : 0;
}

function failedCallCost(error: unknown, feature: CreditFeature) {
  if (error instanceof ChargedProviderError && error.billing.costUsd > 0)
    return error.billing;
  // Only AI answers pass through a charge on a failed request without a task.
  if (feature !== "ai_prompt_responses") return null;
  const costUsd = reportedErrorChargeUsd(error);
  if (!costUsd) return null;
  const path = error instanceof AppError && error.details?.providerPath;
  return { path: path ? path.split("/").filter(Boolean) : [feature], costUsd };
}

// Prompt Research already holds credits for the entire search. Its workers
// report actual costs to that admission instead of reserving a second time.
export interface ResearchMeter {
  recordResearchCost: (costUsd: number) => void;
}

/** One reservation per balance, with independent refusals and prices per call. */
export async function meterProviderCalls<T>(
  billing: Billing | ResearchMeter,
  calls: Call<T>[],
  onBilled?: (costUsd: number) => void,
): Promise<PromiseSettledResult<T>[]> {
  if (!calls.length) return [];
  const research = "recordResearchCost" in billing;
  if (!research && !(await isHostedServerAuthMode()))
    return Promise.allSettled(
      calls.map(async ({ execute }) => (await execute()).data),
    );

  const reservation = research
    ? null
    : await reserve(
        billing,
        calls.map((c) => c.estimatedUsd),
      );
  const billed: Array<ProviderCallCost | null> = calls.map(() => null);
  const report = research ? billing.recordResearchCost : onBilled;
  const results = Promise.allSettled(
    calls.map(async ({ execute }, index) => {
      if (reservation?.refusedCalls.includes(index))
        throw new AppError("INSUFFICIENT_CREDITS");
      try {
        const result = await execute();
        billed[index] = result.billing;
        return result.data;
      } catch (error) {
        billed[index] = failedCallCost(
          error,
          research ? "ai_prompt_responses" : billing.creditFeature,
        );
        if (
          error instanceof DataforseoChargedTaskError &&
          error.isInvalidField &&
          !billed[index]
        ) {
          console.warn("dataforseo.invalid-field", {
            event: "dataforseo.invalid-field",
            path: `/${error.billing.path.join("/")}`,
            field: invalidFieldName(error.message),
          });
          throw new AppError("VALIDATION_ERROR", error.message);
        }
        throw error;
      } finally {
        if (billed[index]) report?.(billed[index].costUsd);
      }
    }),
  );
  if (research || !reservation) return results;
  return settleAfterCalls(results, async () => {
    await Promise.all(
      reservation.holds.map((hold) =>
        settleUsageCredits({
          ...billing,
          hold,
          costs: hold.callIndexes
            .map((index) => billed[index])
            .filter(
              (cost): cost is ProviderCallCost =>
                cost !== null && cost.costUsd > 0,
            ),
        }),
      ),
    );
  });
}

// Leave a minute of clock skew below Autumn's longest lock for late reads.
export const SEARCH_HOLD_TTL_MS = 24 * 60 * 60_000 - 60_000;

export interface SearchHold {
  hold: UsageCreditHold;
  path: string[];
  provider: SearchProvider;
  creditFeature: "ai_prompt_responses" | "rank_tracking";
  chargeAt: ChargeAt;
}

/** A queued batch keeps one hold across accepted tasks and uncharged retries. */
export async function postSearchBatch<T>({
  customer,
  provider,
  creditFeature,
  estimatedUsd,
  execute,
  reservation,
}: Billing &
  Call<T[]> & {
    provider: SearchProvider;
    creditFeature: SearchHold["creditFeature"];
    reservation?: SearchHold;
  }): Promise<{ tasks: T[]; hold: SearchHold | null; postedCostUsd?: number }> {
  const chargeAt = queuedChargeAt[provider];
  if (reservation) {
    if (
      reservation.provider !== provider ||
      reservation.creditFeature !== creditFeature ||
      reservation.chargeAt !== chargeAt
    )
      throw new AppError("INTERNAL_ERROR", "Invalid search reservation");
    const response = await execute();
    return {
      tasks: response.data,
      hold: reservation,
      postedCostUsd: response.billing.costUsd,
    };
  }
  if (!(await isHostedServerAuthMode()))
    return { tasks: (await execute()).data, hold: null };

  const billing = { customer, provider, creditFeature };
  const {
    holds: [hold],
    refusedCalls,
  } = await reserve(billing, [estimatedUsd], SEARCH_HOLD_TTL_MS);
  if (!hold || refusedCalls.includes(0))
    throw new AppError("INSUFFICIENT_CREDITS");

  try {
    const response = await execute();
    const { path, costUsd } = response.billing;
    if (response.data.length || costUsd > 0)
      return {
        tasks: response.data,
        hold: { hold, path, provider, creditFeature, chargeAt },
        postedCostUsd: costUsd,
      };
  } catch (error) {
    const cost = failedCallCost(error, creditFeature);
    await settleUsageCredits({ ...billing, hold, costs: cost ? [cost] : [] });
    throw error;
  }
  // Release before a retry so an exact-balance account can afford the retry.
  await settleUsageCredits({ ...billing, hold, costs: [] });
  return { tasks: [], hold: null };
}

export function settleSearchHold(
  customer: BillingCustomerContext,
  { hold, provider, creditFeature, path }: Omit<SearchHold, "chargeAt">,
  costs: number[],
) {
  // Round once per batch, matching the original reservation.
  const costUsd = costs.reduce((sum, cost) => sum + cost, 0);
  return settleUsageCredits({
    customer,
    hold,
    provider,
    creditFeature,
    costs: costUsd > 0 ? [{ path, costUsd }] : [],
  });
}
