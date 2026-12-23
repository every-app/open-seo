import { and, asc, eq, inArray, sql, type SQL } from "drizzle-orm";
import { db } from "@/db";
import { aiObservations, aiPrompts, aiSources, aiMatches } from "@/db/schema";
import type { ObservationRow } from "./aiVisibilityConfigurationRepository";

const observationColumns = {
  id: aiObservations.id,
  runId: aiObservations.runId,
  promptId: aiObservations.promptId,
  engine: aiObservations.engine,
  excludeFromMetrics: aiObservations.excludeFromMetrics,
  branded: aiObservations.branded,
  status: aiObservations.status,
  collectedAt: aiObservations.collectedAt,
  error: aiObservations.error,
  prompt: aiPrompts.text,
  topic: aiPrompts.topic,
};
const answerOrder = [
  asc(aiPrompts.topic),
  asc(aiPrompts.text),
  asc(aiObservations.engine),
];
function inRuns(runIds: string[], promptId?: string) {
  return and(
    inArray(aiObservations.runId, runIds),
    promptId ? eq(aiObservations.promptId, promptId) : undefined,
  );
}

export type ObservationWithPrompt = ObservationRow & {
  prompt: string;
  topic: string;
};

const observationsWhere = (condition: SQL | undefined) =>
  db
    .select({
      ...observationColumns,
      answerMarkdown: aiObservations.answerMarkdown,
    })
    .from(aiObservations)
    .innerJoin(aiPrompts, eq(aiPrompts.id, aiObservations.promptId))
    .where(condition)
    .orderBy(...answerOrder);

/** Answers with their prompt's exact text and current topic. */
export async function getObservations(
  runIds: string[],
): Promise<ObservationWithPrompt[]> {
  return runIds.length ? observationsWhere(inRuns(runIds)) : [];
}

/** At most 100 answers at once, D1's bind limit. */
export async function getObservationsById(
  ids: string[],
): Promise<ObservationWithPrompt[]> {
  return ids.length ? observationsWhere(inArray(aiObservations.id, ids)) : [];
}

/** Every page the runs' answers cite, without the answers. */
export async function getRunSources(runIds: string[], promptId?: string) {
  if (!runIds.length) return [];
  return db
    .select({
      observationId: aiSources.observationId,
      url: aiSources.url,
      domain: aiSources.domain,
      title: aiSources.title,
    })
    .from(aiSources)
    .innerJoin(aiObservations, eq(aiObservations.id, aiSources.observationId))
    .where(inRuns(runIds, promptId))
    .orderBy(asc(aiSources.observationId), asc(aiSources.position));
}

export async function getObservation(id: string) {
  return (
    (
      await db
        .select({
          ...observationColumns,
          answerMarkdown: aiObservations.answerMarkdown,
        })
        .from(aiObservations)
        .innerJoin(aiPrompts, eq(aiPrompts.id, aiObservations.promptId))
        .where(eq(aiObservations.id, id))
        .limit(1)
    )[0] ?? null
  );
}

/** The tracking table needs the answer's presence and citation count.
 * Keep full answers and source URLs in the database until opened. Select
 * matches by the same project-checked runs (at most 50), so even a run with
 * 4,000 answers needs only two reads and fits D1's parameter limit. */
export async function getObservationSummaries(
  runIds: string[],
  promptId?: string,
) {
  if (!runIds.length) return { observations: [], matches: [] };
  const condition = inRuns(runIds, promptId);
  const [observations, matches] = await Promise.all([
    db
      .select({
        ...observationColumns,
        hasAnswer:
          sql<number>`case when ${aiObservations.answerMarkdown} <> '' then 1 else 0 end`.mapWith(
            Number,
          ),
        citationCount:
          sql<number>`(select count(*) from ${aiSources} where ${aiSources.observationId} = ${aiObservations.id})`.mapWith(
            Number,
          ),
      })
      .from(aiObservations)
      .innerJoin(aiPrompts, eq(aiPrompts.id, aiObservations.promptId))
      .where(condition)
      .orderBy(...answerOrder),
    db
      .select()
      .from(aiMatches)
      .where(
        inArray(
          aiMatches.observationId,
          db
            .select({ id: aiObservations.id })
            .from(aiObservations)
            .where(condition),
        ),
      ),
  ]);
  return { observations, matches };
}
