import {
  and,
  count,
  countDistinct,
  desc,
  eq,
  exists,
  gt,
  inArray,
  isNull,
  lte,
  ne,
  notInArray,
  or,
  sql,
} from "drizzle-orm";
import { reverse } from "remeda";
import { db } from "@/db";
import { aiMatches, aiObservations, aiRuns, aiSources } from "@/db/schema";

function finishedInPeriod(projectId: string, since: string, end: string) {
  return and(
    eq(aiRuns.projectId, projectId),
    notInArray(aiRuns.status, ["queued", "running"]),
    gt(aiRuns.createdAt, since),
    lte(aiRuns.createdAt, end),
    // Exclude checks still running when the chart loaded.
    or(isNull(aiRuns.completedAt), lte(aiRuns.completedAt, end)),
  );
}

export function hasMeasuredPrompts() {
  return exists(
    db
      .select({ id: aiObservations.id })
      .from(aiObservations)
      .where(
        and(
          eq(aiObservations.runId, aiRuns.id),
          eq(aiObservations.excludeFromMetrics, false),
        ),
      ),
  );
}

/** A check of only excluded prompts must not displace the last ranking. */
export async function latestMetricsRunId(projectId: string) {
  const [run] = await db
    .select({ id: aiRuns.id })
    .from(aiRuns)
    .where(and(eq(aiRuns.projectId, projectId), hasMeasuredPrompts()))
    .orderBy(desc(aiRuns.createdAt), desc(aiRuns.id))
    .limit(1);
  return run?.id;
}

/** Finished runs from every trigger, oldest first. */
export async function listTrendRuns(
  projectId: string,
  since: string,
  end: string,
) {
  const runs = await db
    .select()
    .from(aiRuns)
    .where(and(finishedInPeriod(projectId, since, end), hasMeasuredPrompts()))
    .orderBy(desc(aiRuns.createdAt), desc(aiRuns.id))
    .limit(400);
  return reverse(runs);
}

/** Aggregate in SQL so exporting a period never loads answer text or all its sources. */
export async function getTrendBreakdown(
  projectId: string,
  start: string,
  end: string,
) {
  const answered = and(
    finishedInPeriod(projectId, start, end),
    eq(aiObservations.excludeFromMetrics, false),
    eq(aiObservations.status, "completed"),
    ne(aiObservations.answerMarkdown, ""),
  );
  const mentions = count(sql`case when ${aiMatches.mentioned} then 1 end`);
  const citingAnswers = countDistinct(aiObservations.id);
  const [brands, pages] = await Promise.all([
    db
      .select({
        domain: aiMatches.domain,
        own: aiMatches.own,
        answers: count(),
        mentions,
        citations: count(sql`case when ${aiMatches.cited} then 1 end`),
      })
      .from(aiRuns)
      .innerJoin(aiObservations, eq(aiObservations.runId, aiRuns.id))
      .innerJoin(aiMatches, eq(aiMatches.observationId, aiObservations.id))
      .where(and(answered, eq(aiObservations.branded, false)))
      .groupBy(aiMatches.domain, aiMatches.own)
      .orderBy(desc(mentions), desc(aiMatches.own), aiMatches.domain),
    // As in the Citations tab, include branded prompts and count a URL once per answer.
    db
      .select({
        url: aiSources.url,
        answers: citingAnswers,
        prompts: countDistinct(aiObservations.promptId),
      })
      .from(aiRuns)
      .innerJoin(aiObservations, eq(aiObservations.runId, aiRuns.id))
      .innerJoin(aiSources, eq(aiSources.observationId, aiObservations.id))
      .where(answered)
      .groupBy(aiSources.url)
      .orderBy(desc(citingAnswers), aiSources.url)
      .limit(100),
  ]);
  return { brands, pages };
}

/** One row per answer with the own brand's identity and results. */
export async function getTrendObservations(runIds: string[]) {
  const rows = [];
  for (let offset = 0; offset < runIds.length; offset += 20) {
    rows.push(
      ...(await db
        .select({
          runId: aiObservations.runId,
          promptId: aiObservations.promptId,
          engine: aiObservations.engine,
          branded: aiObservations.branded,
          status: aiObservations.status,
          // Not the answer itself: trend reads hundreds of runs.
          hasAnswer:
            sql<number>`CASE WHEN ${aiObservations.answerMarkdown} IS NULL THEN 0 ELSE 1 END`.mapWith(
              Number,
            ),
          brandName: aiMatches.name,
          brandDomain: aiMatches.domain,
          mentioned: aiMatches.mentioned,
          cited: aiMatches.cited,
        })
        .from(aiObservations)
        .leftJoin(
          aiMatches,
          and(
            eq(aiMatches.observationId, aiObservations.id),
            eq(aiMatches.own, true),
          ),
        )
        .where(
          and(
            eq(aiObservations.excludeFromMetrics, false),
            inArray(aiObservations.runId, runIds.slice(offset, offset + 20)),
          ),
        )),
    );
  }
  return rows;
}
