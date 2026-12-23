import { and, asc, eq, getTableColumns, isNull } from "drizzle-orm";
import { chunk, pick } from "remeda";
import { db } from "@/db";
import { excludedValues, rowsPerInsert } from "@/db/bulkInsert";
import { runBatch, type BatchExecutor as Tx } from "@/db/runBatch";
import { normalizeAiSuggestion } from "@/shared/ai-prompt-suggestions";
import { aiTrackers, aiPrompts, projects } from "@/db/schema";
import type { aiRuns, aiObservations } from "@/db/schema";

export type TrackerRow = typeof aiTrackers.$inferSelect;
export type PromptRow = typeof aiPrompts.$inferSelect;
export type RunRow = typeof aiRuns.$inferSelect;
export type ObservationRow = typeof aiObservations.$inferSelect;
export interface ConfigurationRows {
  tracker: TrackerRow;
  prompts: PromptRow[];
}

export async function getTracker(projectId: string) {
  return (
    (
      await db
        .select()
        .from(aiTrackers)
        .where(eq(aiTrackers.projectId, projectId))
        .limit(1)
    )[0] ?? null
  );
}

export async function getConfiguration(
  projectId: string,
): Promise<ConfigurationRows | null> {
  const tracker = await getTracker(projectId);
  if (!tracker) return null;
  const prompts = await db
    .select()
    .from(aiPrompts)
    .where(eq(aiPrompts.trackerId, tracker.id))
    .orderBy(asc(aiPrompts.createdAt), asc(aiPrompts.id));
  return { tracker, prompts };
}

export async function saveConfiguration(rows: ConfigurationRows) {
  await runBatch((tx) => writeConfiguration(tx, rows));
}

/** Upserts the tracker's collection settings and every prompt. */
export function writeConfiguration(tx: Tx, rows: ConfigurationRows) {
  const { tracker } = rows;
  return [
    tx
      .insert(aiTrackers)
      .values(tracker)
      .onConflictDoUpdate({
        target: aiTrackers.id,
        set: {
          chatgpt: tracker.chatgpt,
          gemini: tracker.gemini,
          googleAiOverview: tracker.googleAiOverview,
          googleAiMode: tracker.googleAiMode,
          claude: tracker.claude,
          perplexity: tracker.perplexity,
          locationCode: tracker.locationCode,
          languageCode: tracker.languageCode,
        },
      }),
    ...chunk(rows.prompts, rowsPerInsert(aiPrompts)).map((prompts) =>
      tx
        .insert(aiPrompts)
        .values(prompts)
        .onConflictDoUpdate({
          target: aiPrompts.id,
          set: excludedValues(
            pick(getTableColumns(aiPrompts), [
              "topic",
              "paused",
              "archived",
              "excludeFromMetrics",
            ]),
          ),
        }),
    ),
  ];
}

/** One keyword per line, so a keyword itself never holds a line break. */
function researchKeywordsText(names: string[]) {
  const keywords = [
    ...new Map(
      names.map((name) => [
        normalizeAiSuggestion(name),
        name.replace(/\s+/g, " ").trim(),
      ]),
    ).values(),
  ].filter(Boolean);
  return keywords.join("\n") || null;
}

/** Fills a project's missing Prompt Research keywords, in the given order. */
export function writeResearchKeywords(
  tx: Tx,
  projectId: string,
  names: string[],
) {
  return [
    tx
      .update(projects)
      .set({ aiResearchKeywords: researchKeywordsText(names) })
      .where(
        and(eq(projects.id, projectId), isNull(projects.aiResearchKeywords)),
      ),
  ];
}

/** Replaces a project's Prompt Research keywords with the given list. */
export async function replaceResearchKeywords(
  projectId: string,
  names: string[],
) {
  await db
    .update(projects)
    .set({ aiResearchKeywords: researchKeywordsText(names) })
    .where(eq(projects.id, projectId));
}
