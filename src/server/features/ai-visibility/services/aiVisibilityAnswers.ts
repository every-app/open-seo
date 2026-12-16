import {
  fetchAiTrackingTaskResult,
  type AiTrackingAnswer,
} from "@/server/lib/dataforseo";
import { asAppError } from "@/server/lib/errors";
import type { AiPendingTask } from "./aiVisibilityCollection";
import type { AiBrand, AiEngine } from "@/shared/ai-visibility";
import {
  parseDataforseoAnswer,
  type ParsedAiAnswer,
} from "../providers/aiEvidence";
import { AiVisibilityRepository as repo } from "../repositories/AiVisibilityRepository";
import { aiBrands } from "./aiVisibilityConfiguration";
import { matchAiBrand } from "./aiVisibilityMatching";
import {
  readCloroAnswer,
  cloroRequestFailure,
  logCloroAnswerFailure,
  type CloroFailure,
} from "../providers/cloro";

export type Answer =
  | (AiTrackingAnswer & { cloro?: CloroFailure })
  | { status: "completed"; answer: ParsedAiAnswer };

/** Brands come from the project as each answer is matched. */
export async function runBrands(runId: string) {
  const run = await repo.getRunInternal(runId);
  const project = run ? await repo.getProject(run.projectId) : null;
  if (!run || !project) return null;
  return aiBrands(project, await repo.listCompetitors(project.id));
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
  onResult: (
    task: AiPendingTask,
    result: Answer | { status: "pending" },
  ) => Promise<unknown>,
) {
  const cloroCosts: Record<string, number> = {};
  // A retried step can have saved an answer before checkpointing the price.
  // Read its free Cloro receipt again without overwriting saved evidence.
  const reads = tasks.filter(
    (task) => task.provider === "cloro" || unsaved.has(task.tag),
  );
  for (let i = 0; i < reads.length; i += TASK_GET_CONCURRENCY) {
    const chunk = reads.slice(i, i + TASK_GET_CONCURRENCY);
    const outcomes = await Promise.allSettled(
      chunk.map((task) =>
        task.provider === "cloro"
          ? readCloroAnswer(task)
          : fetchAiTrackingTaskResult(task),
      ),
    );
    for (const [index, outcome] of outcomes.entries()) {
      const task = chunk[index];
      if (
        outcome.status === "rejected" &&
        task.provider === "cloro" &&
        unsaved.has(task.tag)
      )
        logCloroAnswerFailure(
          runId,
          task,
          "poll",
          asAppError(outcome.reason)?.code ?? "INTERNAL_ERROR",
          cloroRequestFailure(outcome.reason),
        );
      const result =
        outcome.status === "fulfilled"
          ? outcome.value
          : ({ status: "pending" } as const);
      if (unsaved.has(task.tag)) await onResult(task, result);
      if ("costUsd" in result && result.costUsd !== undefined)
        cloroCosts[task.tag] = result.costUsd;
    }
  }
  return Object.keys(cloroCosts).length ? cloroCosts : undefined;
}

/** Saves a finished answer with its citations and brand results, or fails it. */
export async function saveAiOutcome(
  runId: string,
  task: { tag: string; engine: AiEngine },
  outcome: Answer,
  brands: AiBrand[],
  stage: "live" | "read" | "late",
) {
  if (outcome.status === "failed") {
    if (outcome.cloro)
      logCloroAnswerFailure(runId, task, stage, outcome.code, outcome.cloro);
    else
      console.warn(
        `[ai-visibility] ${runId} answer ${task.tag} failed: ${outcome.message}`,
      );
    await repo.failPendingObservations(runId, outcome.code, [task.tag]);
    return;
  }
  const answer =
    "answer" in outcome
      ? outcome.answer
      : parseDataforseoAnswer(outcome.result, task.engine);
  if (!answer) {
    console.error(
      `[ai-visibility] ${runId} answer ${task.tag} has a shape we cannot read`,
    );
    await repo.failPendingObservations(runId, "INTERNAL_ERROR", [task.tag]);
    return;
  }
  await saveAiAnswer(task.tag, answer, brands);
}

/** Saves one answer with its citations and brand results. */
export async function saveAiAnswer(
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
      ...brand,
      ...matchAiBrand(answer, brand),
    })),
  });
}
