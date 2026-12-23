import {
  and,
  asc,
  count,
  desc,
  eq,
  inArray,
  isNull,
  lte,
  ne,
  sql,
} from "drizzle-orm";
import { chunk, sortBy } from "remeda";
import { db } from "@/db";
import { hasMeasuredPrompts } from "./aiVisibilityTrendRepository";
import { rowsPerInsert } from "@/db/bulkInsert";
import { runBatch } from "@/db/runBatch";
import {
  getObservations,
  getObservation,
  getObservationSummaries,
  getObservationsById,
  getRunSources,
} from "./aiVisibilityResultRepository";
export type { ObservationWithPrompt } from "./aiVisibilityResultRepository";
import {
  aiTrackers,
  aiPrompts,
  aiRuns,
  aiObservations,
  aiSources,
  aiMatches,
  projects,
  projectCompetitors,
} from "@/db/schema";
import {
  getTracker,
  getConfiguration,
  saveConfiguration,
  replaceResearchKeywords,
  type ObservationRow,
  type RunRow,
  type TrackerRow,
} from "./aiVisibilityConfigurationRepository";
export type {
  ConfigurationRows,
  RunRow,
  ObservationRow,
  PromptRow,
  TrackerRow,
} from "./aiVisibilityConfigurationRepository";

const ACTIVE_RUN_STATUSES: RunRow["status"][] = ["queued", "running"];

// Editing prompt text creates a new ID. Match all active IDs in one bind
// so a large tracker stays within D1's parameter limit.
async function enableScheduleIfUnchanged(
  tracker: TrackerRow,
  promptIds: string[],
  changes: Pick<
    TrackerRow,
    "enabled" | "scheduleInterval" | "nextCheckAt" | "lastSkipReason"
  >,
) {
  const updated = await db
    .update(aiTrackers)
    .set(changes)
    .where(
      and(
        eq(aiTrackers.id, tracker.id),
        eq(aiTrackers.projectId, tracker.projectId),
        eq(aiTrackers.enabled, tracker.enabled),
        eq(aiTrackers.locationCode, tracker.locationCode),
        eq(aiTrackers.languageCode, tracker.languageCode),
        eq(aiTrackers.chatgpt, tracker.chatgpt),
        eq(aiTrackers.gemini, tracker.gemini),
        eq(aiTrackers.claude, tracker.claude),
        eq(aiTrackers.perplexity, tracker.perplexity),
        eq(aiTrackers.googleAiOverview, tracker.googleAiOverview),
        eq(aiTrackers.googleAiMode, tracker.googleAiMode),
        eq(aiTrackers.scheduleInterval, tracker.scheduleInterval),
        tracker.nextCheckAt === null
          ? isNull(aiTrackers.nextCheckAt)
          : eq(aiTrackers.nextCheckAt, tracker.nextCheckAt),
        sql`(
      select coalesce(string_agg(${aiPrompts.id}, ',' order by ${aiPrompts.id}), '')
      from ${aiPrompts} where ${aiPrompts.trackerId} = ${tracker.id}
      and not ${aiPrompts.paused} and not ${aiPrompts.archived}
    ) = ${sortBy(promptIds, (id) => id).join(",")}`,
      ),
    )
    .returning({ id: aiTrackers.id });
  return updated.length > 0;
}

/** One atomic batch; the one-active-run index rejects a second active run. */
async function createRun(
  run: typeof aiRuns.$inferInsert,
  observations: (typeof aiObservations.$inferInsert)[],
) {
  await runBatch((tx) => [
    tx.insert(aiRuns).values(run),
    // A full tracker is 4,000 answers, too many for one statement each.
    ...chunk(observations, rowsPerInsert(aiObservations)).map((rows) =>
      tx.insert(aiObservations).values(rows),
    ),
  ]);
}

async function getRun(projectId: string, runId: string) {
  return (
    (
      await db
        .select()
        .from(aiRuns)
        .where(and(eq(aiRuns.projectId, projectId), eq(aiRuns.id, runId)))
        .limit(1)
    )[0] ?? null
  );
}

async function getRunInternal(runId: string) {
  return (
    (await db.select().from(aiRuns).where(eq(aiRuns.id, runId)).limit(1))[0] ??
    null
  );
}

async function listRuns(projectId: string, limit = 20) {
  return db
    .select()
    .from(aiRuns)
    .where(eq(aiRuns.projectId, projectId))
    .orderBy(desc(aiRuns.createdAt), desc(aiRuns.id))
    .limit(limit);
}

async function getActiveRun(trackerId: string) {
  return (
    (
      await db
        .select()
        .from(aiRuns)
        .where(
          and(
            eq(aiRuns.trackerId, trackerId),
            inArray(aiRuns.status, ACTIVE_RUN_STATUSES),
          ),
        )
        .limit(1)
    )[0] ?? null
  );
}

async function getEvidence(observationIds: string[]) {
  const sources: (typeof aiSources.$inferSelect)[] = [];
  const matches: (typeof aiMatches.$inferSelect)[] = [];
  // Keep every IN list under D1's bind limit; result sets remain bounded by run size.
  for (let offset = 0; offset < observationIds.length; offset += 80) {
    const ids = observationIds.slice(offset, offset + 80);
    const [s, m] = await Promise.all([
      db
        .select()
        .from(aiSources)
        .where(inArray(aiSources.observationId, ids))
        .orderBy(asc(aiSources.position)),
      db.select().from(aiMatches).where(inArray(aiMatches.observationId, ids)),
    ]);
    sources.push(...s);
    matches.push(...m);
  }
  return { sources, matches };
}

/**
 * Prompts with at least one collected answer, in any run. A completed
 * collection with no answer text (no AI Overview shown) does not count.
 */
async function listAnsweredPromptIds(trackerId: string) {
  const rows = await db
    .selectDistinct({ promptId: aiObservations.promptId })
    .from(aiObservations)
    .innerJoin(aiPrompts, eq(aiPrompts.id, aiObservations.promptId))
    .where(
      and(
        eq(aiPrompts.trackerId, trackerId),
        eq(aiObservations.status, "completed"),
        // SQL `<> ''` is also false for NULL, so this excludes both.
        ne(aiObservations.answerMarkdown, ""),
      ),
    );
  return rows.map((row) => row.promptId);
}

/** Replaces an answer's evidence, so a retried collect step stays idempotent. */
async function persistAnswer(input: {
  observationId: string;
  values: Partial<ObservationRow>;
  sources: (typeof aiSources.$inferInsert)[];
  matches: (typeof aiMatches.$inferInsert)[];
}) {
  await runBatch((tx) => [
    tx
      .delete(aiSources)
      .where(eq(aiSources.observationId, input.observationId)),
    tx
      .delete(aiMatches)
      .where(eq(aiMatches.observationId, input.observationId)),
    // Multi-row inserts keep the transaction to a few round trips, so a
    // collect step saving many answers does not hold pooled connections. D1
    // allows 100 bound parameters per statement: 6 columns per source and 8
    // per match.
    ...chunk(input.sources, 16).map((rows) =>
      tx.insert(aiSources).values(rows),
    ),
    ...chunk(input.matches, 12).map((rows) =>
      tx.insert(aiMatches).values(rows),
    ),
    tx
      .update(aiObservations)
      .set(input.values)
      .where(eq(aiObservations.id, input.observationId)),
  ]);
}

/** Fails the given answers, or every unfinished answer in the run. */
async function failPendingObservations(
  runId: string,
  error: string,
  ids?: string[],
) {
  // A rejected post fails 100 answers. Keep each list under D1's bind limit.
  for (const some of ids ? chunk(ids, 80) : [undefined])
    await db
      .update(aiObservations)
      .set({ status: "failed", error })
      .where(
        and(
          eq(aiObservations.runId, runId),
          eq(aiObservations.status, "pending"),
          some ? inArray(aiObservations.id, some) : undefined,
        ),
      );
}

/** Each answer's prompt text, by answer ID. */
async function getObservationPrompts(ids: string[]) {
  const prompts = new Map<string, string>();
  for (const some of chunk(ids, 80)) {
    const rows = await db
      .select({ id: aiObservations.id, prompt: aiPrompts.text })
      .from(aiObservations)
      .innerJoin(aiPrompts, eq(aiPrompts.id, aiObservations.promptId))
      .where(inArray(aiObservations.id, some));
    for (const row of rows) prompts.set(row.id, row.prompt);
  }
  return prompts;
}

/** Advances a due tracker only if no one else has since, like claimDueConfig. */
async function claimDueTracker(input: {
  trackerId: string;
  observedNextCheckAt: string;
  values: Partial<TrackerRow>;
}) {
  const claimed = await db
    .update(aiTrackers)
    .set(input.values)
    .where(
      and(
        eq(aiTrackers.id, input.trackerId),
        eq(aiTrackers.enabled, true),
        eq(aiTrackers.nextCheckAt, input.observedNextCheckAt),
      ),
    )
    .returning({ id: aiTrackers.id });
  return claimed.length > 0;
}

export const AiVisibilityRepository = {
  listResearchKeywords: async (projectId: string) =>
    (
      (
        await db
          .select({ keywords: projects.aiResearchKeywords })
          .from(projects)
          .where(eq(projects.id, projectId))
      )[0]?.keywords ?? ""
    )
      .split("\n")
      .filter(Boolean),
  replaceResearchKeywords,
  getTracker,
  getConfiguration,
  saveConfiguration,
  enableScheduleIfUnchanged,
  updateTracker: (id: string, values: Partial<TrackerRow>) =>
    db.update(aiTrackers).set(values).where(eq(aiTrackers.id, id)),
  claimDueTracker,
  /** Oldest due first; every processed tracker advances its next check. */
  listDue: (now: string) =>
    db
      .select({ tracker: aiTrackers, organizationId: projects.organizationId })
      .from(aiTrackers)
      .innerJoin(projects, eq(projects.id, aiTrackers.projectId))
      .where(
        and(
          eq(aiTrackers.enabled, true),
          lte(aiTrackers.nextCheckAt, now),
          isNull(projects.archivedAt),
        ),
      )
      .orderBy(asc(aiTrackers.nextCheckAt))
      .limit(50),
  createRun,
  getRun,
  getRunInternal,
  listRuns,
  getActiveRun,
  /** The last run started at a quoted price: every run but a scheduled one. */
  latestQuotedRunId: async (projectId: string) => {
    const [last] = await db
      .select({ id: aiRuns.id })
      .from(aiRuns)
      .where(
        and(eq(aiRuns.projectId, projectId), ne(aiRuns.trigger, "scheduled")),
      )
      .orderBy(desc(aiRuns.createdAt), desc(aiRuns.id))
      .limit(1);
    return last?.id;
  },
  getLatestScheduledRun: async (
    projectId: string,
    { measuredOnly = false } = {},
  ) =>
    (
      await db
        .select()
        .from(aiRuns)
        .where(
          and(
            eq(aiRuns.projectId, projectId),
            ne(aiRuns.trigger, "manual"),
            measuredOnly ? hasMeasuredPrompts() : undefined,
          ),
        )
        .orderBy(desc(aiRuns.createdAt), desc(aiRuns.id))
        .limit(1)
    )[0] ?? null,
  updateRun: (id: string, values: Partial<RunRow>) =>
    db.update(aiRuns).set(values).where(eq(aiRuns.id, id)),
  /**
   * Updates a run only while it is queued or running, and reports whether it
   * did, so a failed run can't be restarted by a workflow that read it first.
   */
  updateActiveRun: async (id: string, values: Partial<RunRow>) =>
    (
      await db
        .update(aiRuns)
        .set(values)
        .where(
          and(eq(aiRuns.id, id), inArray(aiRuns.status, ACTIVE_RUN_STATUSES)),
        )
        .returning({ id: aiRuns.id })
    ).length > 0,
  getObservations,
  getObservationSummaries,
  getObservationsById,
  getRunSources,
  getObservation,
  getObservationPrompts,
  listAnsweredPromptIds,
  /** How many of each run's answers ended the same way. */
  countOutcomes: (runIds: string[]) =>
    runIds.length
      ? db
          .select({
            runId: aiObservations.runId,
            excludeFromMetrics: aiObservations.excludeFromMetrics,
            status: aiObservations.status,
            error: aiObservations.error,
            count: count(),
          })
          .from(aiObservations)
          .where(inArray(aiObservations.runId, runIds))
          .groupBy(
            aiObservations.runId,
            aiObservations.excludeFromMetrics,
            aiObservations.status,
            aiObservations.error,
          )
      : Promise.resolve([]),
  listPendingObservationIds: async (runId: string) =>
    (
      await db
        .select({ id: aiObservations.id })
        .from(aiObservations)
        .where(
          and(
            eq(aiObservations.runId, runId),
            eq(aiObservations.status, "pending"),
          ),
        )
    ).map((row) => row.id),
  listFailedObservationIds: async (runId: string, errors: string[]) =>
    (
      await db
        .select({ id: aiObservations.id })
        .from(aiObservations)
        .where(
          and(
            eq(aiObservations.runId, runId),
            eq(aiObservations.status, "failed"),
            inArray(aiObservations.error, errors),
          ),
        )
    ).map((row) => row.id),
  getEvidence,
  persistAnswer,
  failPendingObservations,
  getProject: async (projectId: string) =>
    (
      await db
        .select()
        .from(projects)
        .where(eq(projects.id, projectId))
        .limit(1)
    )[0] ?? null,
  listCompetitors: (projectId: string) =>
    db
      .select()
      .from(projectCompetitors)
      .where(eq(projectCompetitors.projectId, projectId)),
};
