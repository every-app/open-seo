import { parseRetryAfterMs } from "./audit/crawl-throttle";
import { AppError } from "./errors";

export enum ProviderLimit {
  Concurrency = "concurrency",
  PerMinute = "per-minute",
}

const MAX_ATTEMPTS = 4;
const MINUTE_MS = 60_000;

// Only an explicit refusal with no reported charge can be replayed.
export class ProviderLimitError extends AppError {
  readonly retryAfterMs: number;

  constructor(
    readonly limit: ProviderLimit,
    headers: Headers,
    details: Record<string, string>,
  ) {
    super(
      "RATE_LIMITED",
      "The search provider is busy. Try again shortly.",
      details,
    );
    this.retryAfterMs = parseRetryAfterMs(headers.get("retry-after")) ?? 0;
  }
}

export async function waitForProviderRetry(ms: number, signal: AbortSignal) {
  if (signal.aborted) return;
  await new Promise<void>((resolve) => {
    const timer = setTimeout(finish, ms);
    function finish() {
      clearTimeout(timer);
      signal.removeEventListener("abort", finish);
      resolve();
    }
    signal.addEventListener("abort", finish, { once: true });
  });
}

/** All attempts share the caller's deadline, credit hold and optional AI budget. */
export async function withProviderBackoff<T>(
  signal: AbortSignal,
  run: () => Promise<T>,
  budget:
    | { untilDeadline: true }
    | { takeRetry?: () => boolean; minuteRetryDeadline?: number },
): Promise<T> {
  let last: ProviderLimitError | undefined;
  for (let attempt = 1; ; attempt++) {
    try {
      const result = await run();
      if (last)
        console.info("provider.limit-recovered", { ...last.details, attempt });
      return result;
    } catch (error) {
      if (!(error instanceof ProviderLimitError)) throw error;
      const perMinute = error.limit === ProviderLimit.PerMinute;
      const retryBy =
        perMinute && "minuteRetryDeadline" in budget
          ? budget.minuteRetryDeadline
          : undefined;
      const now = Date.now();
      const base = perMinute ? 5000 : 1000;
      const backoff =
        retryBy === undefined
          ? base * 2 ** Math.min(attempt - 1, 2)
          : MINUTE_MS - (now % MINUTE_MS);
      const delayMs =
        Math.max(error.retryAfterMs, backoff) + Math.floor(Math.random() * 500);
      const details = { ...error.details, attempt, limit: error.limit };
      if (
        signal.aborted ||
        (retryBy !== undefined && now + delayMs > retryBy) ||
        (!("untilDeadline" in budget) &&
          (attempt >= MAX_ATTEMPTS || budget.takeRetry?.() === false))
      ) {
        console.warn("provider.limit-exhausted", details);
        throw error;
      }
      console.warn("provider.limit-retry", { ...details, delayMs });
      await waitForProviderRetry(delayMs, signal);
      if (signal.aborted || (retryBy !== undefined && Date.now() > retryBy))
        throw error;
      last = error;
    }
  }
}
