import {
  pollSearch,
  type AiPendingTask,
  type Answer,
} from "../providers/search";
import { ChargeAt, queuedChargeAt } from "@/server/billing/searchCharges";
import type { AiBrand } from "@/shared/ai-visibility";
import type { ParsedAiAnswer } from "../providers/aiEvidence";
import { AiVisibilityRepository as repo } from "../repositories/AiVisibilityRepository";
import { aiBrands } from "./aiVisibilityConfiguration";
import { matchAiBrand } from "./aiVisibilityMatching";

/** Brands come from the project as each answer is matched. */
export async function runBrands(runId: string) {
  const run = await repo.getRunInternal(runId);
  const project = run ? await repo.getProject(run.projectId) : null;
  if (!run || !project) return null;
  return aiBrands(
    project,
    await repo.listCompetitors(project.id),
    run.brandPatterns,
  );
}

/** Concurrent task_get requests within a collect step. */
const TASK_GET_CONCURRENCY = 25;

/**
 * Reads each task once (task_get is free), a chunk at a time, and hands each
 * result over as it comes. A failed read counts as pending, to be read again.
 */
export async function readAiTasks(
  runId: string,
  tasks: AiPendingTask[],
  unsaved: Set<string>,
  stage: "read" | "late" | "final",
  onResult: (
    task: AiPendingTask,
    result: Awaited<ReturnType<typeof pollSearch>>,
  ) => Promise<unknown>,
) {
  const taskCosts: Record<string, number> = {};
  // A retried step can have saved an answer before checkpointing the price.
  // Re-read a completion-billed receipt without overwriting saved evidence.
  const reads = tasks.filter(
    (task) =>
      unsaved.has(task.tag) ||
      queuedChargeAt[task.provider ?? "dataforseo"] === ChargeAt.Completion,
  );
  for (let i = 0; i < reads.length; i += TASK_GET_CONCURRENCY) {
    const chunk = reads.slice(i, i + TASK_GET_CONCURRENCY);
    const outcomes = await Promise.all(
      chunk.map((task) =>
        pollSearch(runId, task, unsaved.has(task.tag) ? stage : "cost"),
      ),
    );
    for (const [index, result] of outcomes.entries()) {
      const task = chunk[index];
      // A saved answer can still need another free read to recover its charge.
      if (result.status === "pending" || unsaved.has(task.tag))
        await onResult(task, result);
      if ("costUsd" in result && result.costUsd !== undefined)
        taskCosts[task.taskId] = result.costUsd;
    }
  }
  return Object.keys(taskCosts).length ? taskCosts : undefined;
}

/** Saves a finished answer with its citations and brand results, or fails it. */
export async function saveAiOutcome(
  runId: string,
  task: { tag: string },
  outcome: Answer,
  brands: AiBrand[],
) {
  if (outcome.status === "failed") {
    await repo.failPendingObservations(runId, outcome.code, [task.tag]);
    return;
  }
  await saveAiAnswer(task.tag, outcome.answer, brands);
}

/** Saves one answer with its citations and brand results. */
async function saveAiAnswer(
  observationId: string,
  answer: ParsedAiAnswer,
  brands: AiBrand[],
) {
  await repo.persistAnswer({
    observationId,
    values: {
      status: "completed",
      collectedAt: answer.collectedAt ?? new Date().toISOString(),
      answerMarkdown: answer.answerMarkdown,
      error: null,
    },
    sources: answer.citations.map((citation) => ({
      id: crypto.randomUUID(),
      observationId,
      ...citation,
    })),
    matches: brands.map((brand) => ({
      id: crypto.randomUUID(),
      observationId,
      name: brand.name,
      domain: brand.domain,
      own: brand.own,
      ...matchAiBrand(answer, brand),
    })),
  });
}
