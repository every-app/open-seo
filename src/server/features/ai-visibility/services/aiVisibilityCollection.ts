import { groupBy } from "remeda";
import { NonRetryableError } from "cloudflare:workflows";
import type { BillingCustomerContext } from "@/server/billing/subscription";
import { MAX_TASKS_PER_POST } from "@/server/lib/dataforseo";
import { creditsForProviderUsd } from "@/shared/billing";
import {
  AI_LIVE_ANSWERS_PER_STEP,
  AI_SEARCH_ATTEMPTS,
  aiEngineUsesModelApi,
  aiRunIsQueued,
} from "@/shared/ai-visibility";
import { AiVisibilityRepository as repo } from "../repositories/AiVisibilityRepository";
import {
  type LiveBatchInput,
  type AiReservation,
  type AiTaskBatch,
  type AiPendingTask,
  type AiLiveTask,
  type AiTaskRef,
  type AiRunMarket,
  requiresSerialChecks,
  searchLive,
  submitSearch,
} from "../providers/search";
import { runBrands, readAiTasks, saveAiOutcome } from "./aiVisibilityAnswers";
import { aiAnswerUsd } from "./aiVisibilityCost";
import { AI_ANSWER_FAILURES } from "./aiVisibilityErrors";
import { recordAiRunOutcome } from "./aiVisibilityRunOutcome";

/**
 * Marks the run running and groups its answers into batches. Manual runs and
 * small first checks collect live answers so the user sees results sooner.
 * Scheduled runs and large first checks use the cheaper standard queue, which
 * finishes them faster (see aiRunIsQueued). Claude and Perplexity have no
 * LLM Scraper, so every run asks their model API (`modelBatches`). startRun
 * checked credits before the run was created.
 */
export async function prepareAiRun(
  runId: string,
  provider?: AiRunMarket["provider"],
  /** Monthly and top-up credits when the run started. Hosted runs only. */
  balances?: number[],
): Promise<
  {
    market: AiRunMarket;
    /** Answers outside the model API. Absent on plans older deploys saved. */
    answers?: number;
    modelBatches: AiTaskBatch<AiTaskRef>[];
  } & (
    | { live: false; batches: AiTaskBatch<AiTaskRef>[] }
    | { live: true; batches: AiLiveTask<AiTaskRef>[][] }
  )
> {
  const run = await repo.getRunInternal(runId);
  // Stale-run cleanup failed it already; a retry would find the same. The
  // guarded write also catches a cleanup that lands after this read.
  if (!run || !(await repo.updateActiveRun(runId, { status: "running" })))
    throw new NonRetryableError(`Run ${runId} is no longer active.`);
  const observations = await repo.getObservations([runId]);
  const pending = observations.filter((row) => row.status === "pending");
  // Count every answer, like the quote did, so a retried step decides the same.
  const live = !aiRunIsQueued(run.trigger, observations.length);
  const market = {
    provider,
    locationCode: run.locationCode,
    languageCode: run.languageCode,
  };
  const tasks = pending.map((row) => ({
    tag: row.id,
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
    const batches: AiLiveTask<AiTaskRef>[][] = [];
    const size = (await requiresSerialChecks(provider))
      ? 1
      : AI_LIVE_ANSWERS_PER_STEP;
    for (let i = 0; i < answers.length; i += size)
      batches.push(answers.slice(i, i + size));
    return {
      market,
      answers: answers.length,
      modelBatches,
      live,
      batches,
    };
  }
  const batches = engineBatches(answers, MAX_TASKS_PER_POST);
  return {
    market,
    answers: answers.length,
    modelBatches,
    live,
    batches: balances ? fitBalances(batches, balances, provider) : batches,
  };
}

/**
 * One balance must hold a whole batch, so split the batch where the monthly
 * credits run out. Top-up credits come last: a spending budget can refuse them.
 * A split can round the price up by one credit.
 */
function fitBalances(
  batches: AiTaskBatch<AiTaskRef>[],
  balances: number[],
  provider: AiRunMarket["provider"] = "dataforseo",
) {
  const left = [...balances];
  return batches.flatMap((batch) => {
    const usd = aiAnswerUsd(batch.engine, "queued", provider);
    const credits = (count: number) => creditsForProviderUsd(usd * count);
    let { tasks } = batch;
    const parts: AiTaskBatch<AiTaskRef>[] = [];
    for (const [index, balance] of left.entries()) {
      let count = tasks.length;
      while (count > 0 && credits(count) > balance) count--;
      if (!count) continue;
      left[index] -= credits(count);
      parts.push({ ...batch, tasks: tasks.slice(0, count) });
      tasks = tasks.slice(count);
    }
    // What neither balance covers is refused when posted, without a charge.
    return tasks.length ? [...parts, { ...batch, tasks }] : parts;
  });
}

/** A reservation covers one engine batch. Keep retries from different holds separate. */
function engineBatches(
  answers: (AiLiveTask<AiTaskRef> & { holdLockId?: string })[],
  size: number,
): AiTaskBatch<AiTaskRef>[] {
  const batches: AiTaskBatch<AiTaskRef>[] = [];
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

/** Adds each task's prompt text, just before a provider is asked. */
async function withPrompts<Task extends AiTaskRef>(
  tasks: Task[],
): Promise<(Task & { prompt: string })[]> {
  const ids = tasks.flatMap((t) => (t.prompt === undefined ? [t.tag] : []));
  const read = () => repo.getObservationPrompts(ids);
  // A paid step runs once, so a dropped read must not lose its whole batch.
  const prompts = ids.length ? await read().catch(read) : undefined;
  return tasks.flatMap((task) => {
    const prompt = task.prompt ?? prompts?.get(task.tag);
    return prompt === undefined ? [] : [{ ...task, prompt }];
  });
}

export async function postAiBatch(
  runId: string,
  customer: BillingCustomerContext,
  market: AiRunMarket,
  batch: AiTaskBatch<AiTaskRef>,
  reservation?: AiReservation,
) {
  const { rejected, ...posted } = await submitSearch(
    runId,
    customer,
    market,
    { ...batch, tasks: await withPrompts(batch.tasks) },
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
  batch: LiveBatchInput<AiTaskRef>,
) {
  for (let attempt = 1; attempt <= AI_SEARCH_ATTEMPTS; attempt++) {
    const remaining = await checkpoint(attempt, async () => {
      const brands = await runBrands(runId);
      if (!brands) return;
      return searchLive(
        { runId, customer, market, attempt },
        Array.isArray(batch)
          ? await withPrompts(batch)
          : { ...batch, tasks: await withPrompts(batch.tasks) },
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
  retry: AiTaskBatch<AiTaskRef>[];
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
