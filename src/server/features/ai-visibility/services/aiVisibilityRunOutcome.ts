import { AiVisibilityRepository as repo } from "../repositories/AiVisibilityRepository";
import { AI_ANSWER_FAILURES } from "./aiVisibilityErrors";
import { failAiRun } from "./aiVisibilityRuns";

/**
 * Fails answers that never arrived (collectLateAiAnswers may still fill them
 * in) and records how the run finished.
 */
export async function finalizeAiRun(runId: string) {
  const run = await repo.getRunInternal(runId);
  if (!run || run.status !== "running") return;
  await repo.failPendingObservations(runId, AI_ANSWER_FAILURES.notArrived);
  await recordAiRunOutcome(runId);
}

/** Late answers can change a run's outcome. Only a skipped check sets lastSkipReason. */
export async function recordAiRunOutcome(runId: string) {
  const run = await repo.getRunInternal(runId);
  if (!run) return;
  const rows = await repo.getObservationStatuses([runId]);
  const completed = rows.filter((row) => row.status === "completed").length;
  const status =
    completed === rows.length
      ? "completed"
      : completed > 0
        ? "partial"
        : "failed";
  await repo.updateRun(runId, {
    status,
    completedAt: run.completedAt ?? new Date().toISOString(),
  });
}

export async function markAiRunFailed(runId: string) {
  await failAiRun(runId, AI_ANSWER_FAILURES.runFailed);
}
