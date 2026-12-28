import { env } from "cloudflare:workers";
import { chunk } from "remeda";
import { z } from "zod";
import { billResearchSpend } from "@/server/billing/researchSpend";
import type { BillingCustomerContext } from "@/server/billing/subscription";
import {
  isWorkflowActive,
  readWorkflowStatus,
  startWorkflow,
} from "@/server/lib/startWorkflow";
import { AppError } from "@/server/lib/errors";
import { cloroSlots, finishCloroSlot } from "@/server/lib/cloro/slots";
import { getCachedStrict, setCached } from "@/server/lib/r2-cache";
import {
  requiresSerialChecks,
  searchLive,
  type SearchProvider,
} from "../providers/search";

const BATCH_SIZE = 4;
enum BatchStage {
  Check = "check",
  Start = "start",
  Poll = "poll",
  Output = "output",
}
export const RESEARCH_MARKET = {
  locationCode: 2840,
  languageCode: "en",
} as const;
export const MAX_QUESTIONS = 20;
const answerListSchema = z.array(
  z.object({
    question: z.string(),
    answer: z.string(),
    sources: z
      .array(
        z.object({
          domain: z.string(),
          url: z.string(),
          title: z.string().nullable(),
        }),
      )
      .min(1),
  }),
);
export const answersSchema = answerListSchema.min(1);

// Each independent answer owns one key, so concurrent writes can't overwrite
// earlier results. Read in generated order even when responses arrive out of order.
function answerKey(runId: string, index: number) {
  return `prompt-research-answer:${runId}:${index}`;
}

function countKey(runId: string) {
  return `prompt-research-count:${runId}`;
}

export async function readAnswers(runId: string, count?: number) {
  // Until generation finishes, polling only needs one lookup.
  const total =
    count ??
    z
      .number()
      .int()
      .min(1)
      .max(MAX_QUESTIONS)
      .nullable()
      .parse(await getCachedStrict(countKey(runId)));
  if (total === null)
    return { total, reviewed: false, answers: [], uncited: 0 };
  const rows = await Promise.all(
    Array.from({ length: total }, (_, index) =>
      getCachedStrict(answerKey(runId, index)),
    ),
  );
  const reviewed = rows.filter((row) => row !== null);
  return {
    total,
    reviewed: reviewed.length > 0,
    uncited: reviewed.filter((row) => row === "uncited").length,
    answers: answerListSchema.parse(
      reviewed.filter((row) => row !== "uncited"),
    ),
  };
}

type PromptBatch = {
  provider: SearchProvider;
  serial: boolean;
  runId: string;
  offset: number;
  questions: string[];
  deadline: number;
};

function costKey(runId: string, index: number) {
  return `prompt-research-cost:${runId}:${index}`;
}

// Return raw provider spend even when a response has no usable citations
// or publishing an individual answer fails. Only the coordinator charges.
export async function runPromptBatch(
  batch: PromptBatch,
  customer: BillingCustomerContext,
) {
  const { runId, deadline, provider, offset, questions } = batch;
  const slots = provider === "cloro" ? cloroSlots() : undefined;
  let costUsd = 0;
  // Dispatch each question separately so an earlier answer can be published
  // while the other requests in this worker are still running.
  async function check(prompt: string, index: number) {
    const slot = offset + index;
    let cost = 0;
    let cleanup: Promise<void> | undefined;
    await searchLive(
      {
        runId,
        customer,
        market: { ...RESEARCH_MARKET, provider },
        attempt: 1,
        research: {
          deadline,
          finishCloro(disconnected) {
            if (slots)
              cleanup = finishCloroSlot(slots, runId, slot, disconnected);
          },
          recordResearchCost(usd) {
            cost = usd;
            costUsd += usd;
          },
        },
      },
      [{ engine: "chatgpt", prompt, tag: crypto.randomUUID() }],
      async (_, result) => {
        // Persist the receipt before the answer in case workflow output is lost.
        if (offset > 0) await setCached(costKey(runId, slot), cost, 60 * 60);
        if (result.status !== "completed" || Date.now() >= deadline) return;
        const { answerText, citations } = result.answer;
        if (!answerText) return;
        // An answer without sources advances progress but never enters results.
        if (!citations.length) {
          await setCached(answerKey(runId, slot), "uncited", 60 * 60);
          return;
        }
        await setCached(
          answerKey(runId, slot),
          {
            question: prompt,
            answer: answerText,
            sources: citations.map(({ url, domain, title }) => ({
              url,
              domain,
              title,
            })),
          },
          60 * 60,
        );
      },
    ).catch((error: unknown) =>
      console.error("ai-visibility.prompt-check.failed", {
        runId,
        slot,
        provider: batch.provider,
        reason: error instanceof AppError ? error.code : "unexpected",
      }),
    );
    // Save the answer before waiting on cleanup. A check that expired before
    // reaching the client still owns its original slot.
    if (slots) await (cleanup ?? finishCloroSlot(slots, runId, slot, false));
  }
  if (batch.serial) {
    for (const [index, prompt] of questions.entries()) {
      if (Date.now() >= deadline) break;
      await check(prompt, index);
    }
  } else await Promise.all(questions.map(check));
  return { costUsd };
}

// A sibling can lose its workflow output while a receipt is still being
// written. Retry only missing receipts, in parallel, within the step budget.
async function recoverCost(key: string) {
  for (const delay of [0, 250, 1000, 3000, 5000, 10000]) {
    if (delay) await new Promise((resolve) => setTimeout(resolve, delay));
    const value = await getCachedStrict(key).catch(() => null);
    const cost = z.number().nonnegative().safeParse(value);
    if (cost.success) return cost.data;
  }
  console.warn("ai-visibility.prompt-cost.unavailable", key);
  return 0;
}

export async function collectAnswers(
  {
    questions,
    runId,
    deadline,
    provider,
  }: Omit<PromptBatch, "offset" | "serial">,
  customer: BillingCustomerContext,
  onDispatch?: () => void,
) {
  const startedAt = Date.now();
  const serial = await requiresSerialChecks(provider);
  if (Date.now() >= deadline)
    throw new AppError("UPSTREAM_UNAVAILABLE", "Prompt research timed out.");
  await setCached(countKey(runId), questions.length, 60 * 60);
  const batches = serial ? [questions] : chunk(questions, BATCH_SIZE);
  // The coordinator handles the first four while up to four siblings get
  // their own outbound connection slots. Never replay a paid batch.
  const stages: BatchStage[] = [BatchStage.Check];
  onDispatch?.();
  const runs = batches.map(async (group, index) => {
    const promptBatch = {
      provider,
      serial,
      runId,
      questions: group,
      offset: index * BATCH_SIZE,
      deadline,
    };
    if (index === 0) return runPromptBatch(promptBatch, customer);
    const id = runId + "-" + index;
    const workflow = env.AI_VISIBILITY_WORKFLOW;
    stages[index] = BatchStage.Start;
    await startWorkflow(
      workflow,
      { id, params: { promptBatch, customer } },
      "Prompt checks",
    );
    // Polling can return the published answers at the deadline even if
    // the coordinator is still settling the last provider charges.
    stages[index] = BatchStage.Poll;
    while (Date.now() < deadline) {
      const status = await readWorkflowStatus(workflow, id);
      if (status && status !== "missing" && !isWorkflowActive(status)) {
        if (status.status === "complete") {
          stages[index] = BatchStage.Output;
          return z
            .object({ costUsd: z.number().nonnegative() })
            .parse(status.output);
        }
        throw new AppError("UPSTREAM_UNAVAILABLE", "Prompt checks failed.");
      }
      await new Promise((resolve) =>
        setTimeout(resolve, Math.min(5000, deadline - Date.now())),
      );
    }
    // Answers may already be published even if we missed the final status.
    return null;
  });
  const finished = await Promise.allSettled(runs);
  let costUsd = 0;
  const missing: Promise<number>[] = [];
  let deadlineBatches = 0;
  let failedBatches = 0;
  for (const [index, result] of finished.entries()) {
    const context = { runId, provider, batch: index };
    if (result.status === "rejected") {
      failedBatches++;
      const error: unknown = result.reason;
      console.error("ai-visibility.prompt-batch.failed", {
        ...context,
        stage: stages[index],
        reason: error instanceof AppError ? error.code : "unexpected",
      });
    } else if (result.value === null) {
      deadlineBatches++;
      console.warn("ai-visibility.prompt-batch.deadline", context);
    } else {
      costUsd += result.value.costUsd;
      continue;
    }
    // Read receipts only for missing totals, never in addition to a total.
    for (const slot of batches[index].keys()) {
      missing.push(recoverCost(costKey(runId, index * BATCH_SIZE + slot)));
    }
  }
  for (const cost of await Promise.all(missing)) costUsd += cost;
  // Settle once inside the original admission so the hold counts toward
  // the available balance and credit rounding applies to the whole search.
  try {
    const { answers, uncited } = await readAnswers(runId, questions.length);
    console.info("ai-visibility.prompt-answers.summary", {
      runId,
      provider,
      requested: questions.length,
      returned: answers.length,
      uncited,
      missing: questions.length - answers.length - uncited,
      deadlineBatches,
      failedBatches,
      durationMs: Date.now() - startedAt,
    });
    if (!answers.length)
      throw new AppError(
        "UPSTREAM_UNAVAILABLE",
        "ChatGPT returned no answers with sources. Try again.",
      );
    return {
      answers,
      partial: answers.length < questions.length,
    };
  } finally {
    await billResearchSpend(customer, [
      {
        provider,
        creditFeature: "ai_citations",
        operation: "ai_prompt_research_answers",
        costUsd,
      },
    ]);
  }
}
