import { AsyncLocalStorage } from "node:async_hooks";
import {
  checkUsageCreditsDepleted,
  getUsageCreditsRemaining,
  holdTaskCredits,
  TASK_HOLD_CREDITS,
  releaseTaskCredits,
  trackUsageCreditSpend,
  type BillingCustomerContext,
  type UsageCreditHold,
} from "./subscription";
import { toolCreditBudget } from "./toolCreditBudget";
import {
  AUTUMN_SEO_DATA_BALANCE_FEATURE_ID,
  creditsForProviderUsd,
} from "@/shared/billing";
import { AppError } from "@/server/lib/errors";
import { isHostedServerAuthMode } from "@/server/lib/runtime-env";
import type { CreditFeature } from "@/shared/billing-credit-features";
import { errorCodeSchema } from "@/shared/error-codes";

export type ResearchSpend = {
  provider: "openrouter" | "dataforseo" | "context" | "cloro";
  creditFeature: CreditFeature;
  operation: string;
  costUsd: number;
};

// The hold of the admission the current research runs under. It is still on
// the balance when the research bills its spend.
const admissionHold = new AsyncLocalStorage<UsageCreditHold>();

/**
 * Runs paid research that by default any positive balance admits, holding some of
 * that balance until it finishes (see holdTaskCredits). Its provider calls
 * finish and bill even if the balance goes negative meanwhile. Self-hosted
 * research has no balance and runs ungated.
 */
export async function withResearchAdmission<T>(
  customer: BillingCustomerContext,
  refusal: string,
  work: (availableCredits: number | null) => Promise<T>,
  minimumCredits = 0,
): Promise<T> {
  if (!(await isHostedServerAuthMode())) return work(null);
  // Model-backed tools admit work before the exact provider cost is known.
  const budget = toolCreditBudget.getStore();
  if (budget && budget.remaining < TASK_HOLD_CREDITS)
    throw new AppError(
      "SUBREQUEST_LIMIT",
      "This lookup would exceed the research budget for this turn.",
    );
  const gate = await checkUsageCreditsDepleted(customer);
  let available = gate.monthlyRemaining + gate.topupRemaining;
  if (gate.depleted || available < minimumCredits)
    throw new AppError("INSUFFICIENT_CREDITS", refusal);
  let hold = await holdTaskCredits(customer, gate);
  if (!hold) {
    // Credits may have been reserved or spent since the gate. Check once
    // more in case we can still use a smaller hold or top-up credits.
    const left = await getUsageCreditsRemaining(customer.organizationId);
    available = left.monthlyRemaining + left.topupRemaining;
    if (available > 0 && available >= minimumCredits)
      hold = await holdTaskCredits(customer, left);
  }
  if (!hold) {
    throw new AppError(
      "INSUFFICIENT_CREDITS",
      "Your remaining credits are in use by other research that's still running. Try again when it finishes, or add credits.",
      { reason: errorCodeSchema.enum.CREDITS_UNAVAILABLE },
    );
  }
  try {
    return await admissionHold.run(hold, work, available);
  } finally {
    await releaseTaskCredits(customer, hold);
  }
}

/** Settle admitted research after it finishes; depletion must never block it. */
export async function billResearchSpend(
  customer: BillingCustomerContext,
  spend: ResearchSpend[],
) {
  const charges = spend.filter(({ costUsd }) => costUsd > 0);
  if (!charges.length) return;
  try {
    if (!(await isHostedServerAuthMode())) return;
    const budget = toolCreditBudget.getStore();
    if (budget)
      for (const charge of charges)
        budget.remaining -= creditsForProviderUsd(charge.costUsd);
    // Read only to choose the credit pool, never to gate an admitted task.
    // Any excess goes negative on monthly credits, which every org has, rather
    // than disappearing against a top-up balance the user may never have bought.
    let { monthlyRemaining, topupRemaining } = await getUsageCreditsRemaining(
      customer.organizationId,
    );
    // The reading leaves out the credits this research holds itself. Count
    // them back in, or the spend lands on top-ups while monthly credits are left.
    const hold = admissionHold.getStore();
    if (hold?.featureId === AUTUMN_SEO_DATA_BALANCE_FEATURE_ID)
      monthlyRemaining += hold.estimatedCredits;
    else if (hold) topupRemaining += hold.estimatedCredits;
    for (const { provider, creditFeature, operation, costUsd } of charges) {
      const { monthlyCredits, topupCredits } = await trackUsageCreditSpend({
        customer,
        customerId: customer.organizationId,
        creditFeature,
        costUsd,
        monthlyRemaining,
        overdraft: { topupRemaining },
        properties: { provider, operation },
      });
      monthlyRemaining -= monthlyCredits;
      topupRemaining -= topupCredits;
    }
  } catch (error) {
    // A metering failure must not discard completed research. Do not replay
    // an uncertain charge: Autumn track has no idempotency key.
    console.error("Research credit metering failed", {
      organizationId: customer.organizationId,
      projectId: customer.projectId,
      spend: charges,
      error,
    });
  }
}
