import { groupBy } from "remeda";
import { NonRetryableError } from "cloudflare:workflows";
import type { BillingCustomerContext } from "@/server/billing/subscription";
import { MAX_TASKS_PER_POST } from "@/server/lib/dataforseo";
import { isHostedServerAuthMode } from "@/server/lib/runtime-env";
import {
  AI_LIVE_ANSWERS_PER_STEP,
  AI_SEARCH_ATTEMPTS,
  aiEngineUsesModelApi,
} from "@/shared/ai-visibility";
import { AiVisibilityRepository as repo } from "../repositories/AiVisibilityRepository";
import {
  type LiveBatchInput,
  type AiReservation,
  type AiTaskBatch,
  type AiPendingTask,
  type AiLiveTask,
  type AiRunMarket,
  searchLive,
  submitSearch,
} from "../providers/search";
import { runBrands, readAiTasks, saveAiOutcome } from "./aiVisibilityAnswers";
import { AI_ANSWER_FAILURES } from "./aiVisibilityErrors";
import { recordAiRunOutcome } from "./aiVisibilityRunOutcome";

/**
 * Marks the run running and groups its answers into batches. Manual and
 * baseline runs collect live answers so the user sees results sooner.
 * Scheduled runs use the cheaper standard queue. Claude and Perplexity have no
 * LLM Scraper, so every run asks their model API (`modelBatches`). startRun
 * checked credits before the run was created.
 */
export async function prepareAiRun(
  runId: string,
  provider?: AiRunMarket["provider"],
): Promise<
  { market: AiRunMarket; modelBatches: AiTaskBatch[] } & (
    | { live: false; batches: AiTaskBatch[] }
    | { live: true; batches: AiLiveTask[][] }
  )
> {
  const run = await repo.getRunInternal(runId);
  // Stale-run cleanup failed it already; a retry would find the same. The
  // guarded write also catches a cleanup that lands after this read.
  if (!run || !(await repo.updateActiveRun(runId, { status: "running" })))
    throw new NonRetryableError(`Run ${runId} is no longer active.`);
  const pending = (await repo.getObservations([runId])).filter(
    (row) => row.status === "pending",
  );
  const live = run.trigger !== "scheduled";
  const market = {
    provider,
    locationCode: run.locationCode,
    languageCode: run.languageCode,
  };
  const tasks = pending.map((row) => ({
    tag: row.id,
    prompt: row.prompt,
    engine: row.engine,
  }));
  const modelBatches = engineBatches(
    tasks.filter((task) => aiEngineUsesModelApi(task.engine)),
    AI_LIVE_ANSWERS_PER_STEP,
  );
  const answers = tasks.filter((task) => !aiEngineUsesModelApi(task.engine));
  if (provider === "cloro")
    console.info("cloro.ai-visibility.run", {
      event: "cloro.ai-visibility.run",
      runId,
      live,
      answers: answers.length,
      engines: [...new Set(answers.map((task) => task.engine))],
    });
  if (live) {
    const batches: AiLiveTask[][] = [];
    // A self-hoster's Cloro plan can have only one concurrent slot.
    const size =
      provider === "cloro" && !(await isHostedServerAuthMode())
        ? 1
        : AI_LIVE_ANSWERS_PER_STEP;
    for (let i = 0; i < answers.length; i += size)
      batches.push(answers.slice(i, i + size));
    return { market, modelBatches, live, batches };
  }
  return {
    market,
    modelBatches,
    live,
    batches: engineBatches(answers, MAX_TASKS_PER_POST),
  };
}

/** A reservation covers one engine batch. Keep retries from different holds separate. */
function engineBatches(
  answers: (AiLiveTask & { holdLockId?: string })[],
  size: number,
): AiTaskBatch[] {
  const batches: AiTaskBatch[] = [];
  const groups = groupBy(answers, (task) => task.holdLockId ?? task.engine);
  for (const group of Object.values(groups)) {
    const { engine, holdLockId } = group[0];
    const tasks = group.map(({ tag, prompt, attempts }) => ({
      tag,
      prompt,
      attempts,
    }));
    for (let i = 0; i < tasks.length; i += size)
      batches.push({ engine, holdLockId, tasks: tasks.slice(i, i + size) });
  }
  return batches;
}

export async function postAiBatch(
  runId: string,
  customer: BillingCustomerContext,
  market: AiRunMarket,
  batch: AiTaskBatch,
  reservation?: AiReservation,
) {
  const { rejected, ...posted } = await submitSearch(
    runId,
    customer,
    market,
    batch,
    reservation,
  );
  for (const [code, tags] of rejected) {
    // Never lose a paid submission's receipts and hold to a failed status write.
    // Finalization also closes any observations still pending.
    try {
      await repo.failPendingObservations(runId, code, tags);
    } catch {
      console.error("ai-visibility.rejection-write-failed", { runId, code });
    }
  }
  return posted;
}

/** Run only failed prompts again, in a fresh paid step. A replay of an older
 * live step returns undefined and cannot trigger another purchase. */
export async function collectAiLiveBatch(
  checkpoint: (
    attempt: number,
    run: () => Promise<LiveBatchInput | undefined>,
  ) => Promise<LiveBatchInput | undefined>,
  runId: string,
  customer: BillingCustomerContext,
  market: AiRunMarket,
  batch: LiveBatchInput,
) {
  for (let attempt = 1; attempt <= AI_SEARCH_ATTEMPTS; attempt++) {
    const remaining = await checkpoint(attempt, async () => {
      const brands = await runBrands(runId);
      if (!brands) return;
      return searchLive(
        { runId, customer, market, attempt },
        batch,
        async (task, result) => {
          // A failed write must not discard other answers already paid for.
          try {
            await saveAiOutcome(runId, task, result, brands);
          } catch (error) {
            console.error(
              `[ai-visibility] ${runId} could not save answer ${task.tag}:`,
              error,
            );
          }
        },
      );
    });
    if (!remaining) return;
    batch = remaining;
  }
}

/**
 * Reads each pending answer once (task_get is free) and saves finished ones
 * with their citations and brand results. Returns the tasks still pending, and
 * the upstream failures eligible for another submission.
 */
export async function collectAiRound(
  runId: string,
  tasks: AiPendingTask[],
  canRetry: boolean,
): Promise<{
  pending: AiPendingTask[];
  retry: AiTaskBatch[];
  taskCosts?: Record<string, number>;
}> {
  const brands = await runBrands(runId);
  if (!brands) return { pending: [], retry: [] };
  // A retried or timed-out step hands back answers an earlier attempt already
  // saved or failed. Skip them, so each attempt continues where the last one
  // stopped instead of saving every answer again.
  const stillPending = new Set(await repo.listPendingObservationIds(runId));
  const pending: AiPendingTask[] = [];
  const retry: AiPendingTask[] = [];
  const taskCosts = await readAiTasks(
    runId,
    tasks,
    stillPending,
    canRetry ? "read" : "final",
    async (task, result) => {
      if (result.status === "pending") return pending.push(task);
      if (result.status === "retry") return retry.push(task);
      await saveAiOutcome(runId, task, result, brands);
    },
  );
  return {
    pending,
    retry: engineBatches(retry, MAX_TASKS_PER_POST),
    taskCosts,
  };
}

/**
 * Saves answers that missed the collection window and arrived after the run
 * finished. Returns tasks still missing and any final Cloro charges.
 */
export async function collectLateAiAnswers(
  runId: string,
  tasks: AiPendingTask[],
): Promise<{ pending: AiPendingTask[]; taskCosts?: Record<string, number> }> {
  const brands = await runBrands(runId);
  if (!brands) return { pending: [] };
  const missing = new Set(
    await repo.listFailedObservationIds(runId, [
      AI_ANSWER_FAILURES.notArrived,
      AI_ANSWER_FAILURES.previousNotArrived,
    ]),
  );
  const pending: AiPendingTask[] = [];
  const taskCosts = await readAiTasks(
    runId,
    tasks,
    missing,
    "late",
    async (task, result) => {
      if (result.status === "pending") return pending.push(task);
      if (result.status === "completed")
        await saveAiOutcome(runId, task, result, brands);
    },
  );
  // Every read, not only one that saved: a retried step skips the answers an
  // earlier attempt saved before failing here.
  await recordAiRunOutcome(runId);
  return { pending, taskCosts };
}
