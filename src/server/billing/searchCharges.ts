import { AppError } from "@/server/lib/errors";

export type SearchProvider = "cloro" | "dataforseo";

/** Preserve request-level spend separately from a billed task failure. */
export function withReportedCharge(error: AppError, costUsd: number) {
  if (costUsd <= 0) return error;
  const charged = new AppError(error.code, error.message, {
    ...error.details,
    chargedUsd: String(costUsd),
  });
  charged.name = error.name;
  return charged;
}

export enum ChargeAt {
  Submission = "submission",
  Completion = "completion",
}

// A queued search can report its cost when accepted or only when it finishes.
export const queuedChargeAt: Record<SearchProvider, ChargeAt> = {
  dataforseo: ChargeAt.Submission,
  cloro: ChargeAt.Completion,
};

export interface TerminalSearchCost {
  costUsd: number;
  /** Only present if the provider omitted the actual charge. */
  legacyQuoteUsd?: number;
}

/** Only receipts issued under the old terms may use an unconfirmed quote. */
export function terminalSearchCost(
  task: { confirmedChargesOnly?: true },
  result: TerminalSearchCost,
) {
  return task.confirmedChargesOnly
    ? result.costUsd
    : (result.legacyQuoteUsd ?? result.costUsd);
}
