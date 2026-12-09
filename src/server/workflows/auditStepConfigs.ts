import type { WorkflowStepConfig } from "cloudflare:workers";

/**
 * Explicit step configs for the site-audit workflow.
 *
 * Without these, steps inherit the platform default (10-minute timeout,
 * multiple retries with backoff) — production audits against slow/hostile
 * sites burned ~65 minutes replaying a doomed step before erroring. Every
 * step now has a timeout sized to its real work and a small retry budget.
 */

/** Redirect probe of the start URL: up to 5 hops at 10s each. */
export const START_URL_STEP: WorkflowStepConfig = {
  retries: { limit: 2, delay: "5 seconds", backoff: "exponential" },
  timeout: "2 minutes",
};

/** Robots + sitemap walk (bounded at 300 docs / 15s per fetch internally). */
export const DISCOVERY_STEP: WorkflowStepConfig = {
  retries: { limit: 2, delay: "5 seconds", backoff: "exponential" },
  timeout: "4 minutes",
};

/**
 * One crawl chunk: ~90s soft crawl deadline + persistence headroom. Workflows
 * now and then loses an attempt whose code finished (WorkflowInternalError),
 * and a long audit runs enough chunks to hit two losses in a row, so one
 * retry is not enough. Chunk writes are idempotent.
 */
export const CRAWL_CHUNK_STEP: WorkflowStepConfig = {
  retries: { limit: 3, delay: "10 seconds", backoff: "constant" },
  timeout: "5 minutes",
};

/**
 * One Lighthouse URL (mobile + desktop). DataForSEO charges these calls, so a
 * Workflow replay must never issue them again after the step starts.
 */
export const LIGHTHOUSE_FETCH_STEP: WorkflowStepConfig = {
  retries: { limit: 0, delay: "1 second" },
  timeout: "5 minutes",
};

/**
 * Confirms a rendered audit's credit lock. Finalizing a lock twice is refused,
 * so a replay must not run it again; a failed settlement expires on its own.
 * Each of its (up to two) finalizes can wait out an Autumn outage of about 90
 * seconds.
 */
export const SETTLE_RENDERING_STEP: WorkflowStepConfig = {
  retries: { limit: 0, delay: "1 second" },
  timeout: "5 minutes",
};

/** R2 + DB persistence is idempotent and safe to retry after the paid step. */
export const LIGHTHOUSE_PERSIST_STEP: WorkflowStepConfig = {
  retries: { limit: 3, delay: "5 seconds", backoff: "exponential" },
  timeout: "5 minutes",
};

/** Small DB-only steps (validate, select sample, finalize, mark-failed). */
export const DB_STEP: WorkflowStepConfig = {
  retries: { limit: 3, delay: "5 seconds", backoff: "exponential" },
  timeout: "2 minutes",
};

/** Cross-page checks read every page row of the audit — allow more time. */
export const MULTIPAGE_CHECKS_STEP: WorkflowStepConfig = {
  retries: { limit: 2, delay: "5 seconds", backoff: "exponential" },
  timeout: "5 minutes",
};

/**
 * One page through the guideline catalog: fetch, deterministic rules, then the
 * judges. Retries are off for the same reason as the Lighthouse fetch — a
 * replay would re-issue judge calls that were already paid for and answered.
 */
export const GUIDELINES_EVAL_STEP: WorkflowStepConfig = {
  retries: { limit: 0, delay: 0 },
  timeout: "3 minutes",
};

/** DB-only, idempotent on stable ids, so retrying is free. */
export const GUIDELINES_PERSIST_STEP: WorkflowStepConfig = {
  retries: { limit: 3, delay: "5 seconds", backoff: "exponential" },
  timeout: "2 minutes",
};

/**
 * Announcing changed pages to IndexNow after the audit completes. No retries:
 * a replay would re-send URLs that were already announced.
 */
export const INDEXING_STEP: WorkflowStepConfig = {
  retries: { limit: 0, delay: 0 },
  timeout: "2 minutes",
};
