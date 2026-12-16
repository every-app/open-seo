import {
  and,
  asc,
  count,
  desc,
  eq,
  gte,
  inArray,
  lte,
  sql,
  type SQL,
} from "drizzle-orm";
import { db } from "@/db";
import { chunk as chunkRows } from "remeda";
import { getDatabaseProvider } from "@/db/provider";
import { executeInBatches, runBatch } from "@/db/runBatch";
import {
  keywordMetrics,
  projects,
  savedKeywordTagAssignments,
  savedKeywords,
} from "@/db/schema";
import {
  SavedKeywordTagsRepository,
  type SavedKeywordTagRecord,
} from "./SavedKeywordTagsRepository";

type SavedKeywordRecord = typeof savedKeywords.$inferSelect;
type KeywordMetricRecord = typeof keywordMetrics.$inferSelect;
type SavedKeywordsListParams = {
  projectId: string;
  search?: string;
  includeTerms?: string[];
  excludeTerms?: string[];
  minVolume?: number | null;
  maxVolume?: number | null;
  minCpc?: number | null;
  maxCpc?: number | null;
  minDifficulty?: number | null;
  maxDifficulty?: number | null;
  tagIds?: string[];
  tagNames?: string[];
  page?: number;
  pageSize?: number;
  sort?: SavedKeywordSortField;
  order?: "asc" | "desc";
};

type SavedKeywordSortField =
  | "createdAt"
  | "keyword"
  | "searchVolume"
  | "cpc"
  | "competition"
  | "keywordDifficulty"
  | "fetchedAt";

type SavedKeywordListRow = {
  row: SavedKeywordRecord;
  metric: KeywordMetricRecord | null;
  tags: SavedKeywordTagRecord[];
};

type Metric = Omit<KeywordMetricRecord, "id" | "fetchedAt">;

/** Store one project's metrics in a single market. A multi-row Postgres
 * upsert must never target the same keyword twice in one statement. */
async function upsertKeywordMetrics(
  market: Pick<Metric, "projectId" | "locationCode" | "languageCode">,
  metrics: Omit<Metric, keyof typeof market>[],
) {
  if (!metrics.length) return;
  const { projectId, locationCode, languageCode } = market;
  const fetchedAt = new Date().toISOString();
  const unique = new Map(metrics.map((metric) => [metric.keyword, metric]));
  // 11 parameters per row. Send D1's small statements in one batch and
  // keep Postgres to one insert per 500 keywords on its single connection.
  const size = getDatabaseProvider() === "postgres" ? 500 : 9;
  await executeInBatches(chunkRows([...unique.values()], size), (tx, rows) =>
    tx
      .insert(keywordMetrics)
      .values(
        rows.map((row) => ({
          ...row,
          projectId,
          locationCode,
          languageCode,
          fetchedAt,
        })),
      )
      .onConflictDoUpdate({
        target: [
          keywordMetrics.projectId,
          keywordMetrics.keyword,
          keywordMetrics.locationCode,
          keywordMetrics.languageCode,
        ],
        set: {
          searchVolume: sql`excluded.search_volume`,
          cpc: sql`excluded.cpc`,
          competition: sql`excluded.competition`,
          keywordDifficulty: sql`excluded.keyword_difficulty`,
          intent: sql`excluded.intent`,
          monthlySearches: sql`excluded.monthly_searches`,
          fetchedAt: sql`excluded.fetched_at`,
        },
      }),
  );
}

async function countSavedKeywords(projectId: string) {
  const [result] = await db
    .select({ value: count() })
    .from(savedKeywords)
    .where(eq(savedKeywords.projectId, projectId));
  return result?.value ?? 0;
}

async function saveKeywordsToProject(params: {
  projectId: string;
  keywords: string[];
  locationCode: number;
  languageCode: string;
}): Promise<SavedKeywordRecord[]> {
  if (params.keywords.length === 0) return [];

  await runBatch((tx) =>
    params.keywords.map((keyword) =>
      tx
        .insert(savedKeywords)
        .values({
          id: crypto.randomUUID(),
          projectId: params.projectId,
          keyword,
          locationCode: params.locationCode,
          languageCode: params.languageCode,
        })
        .onConflictDoNothing(),
    ),
  );

  return listSavedKeywordRowsByKeywords(params);
}

function escapeLike(value: string) {
  return value.replace(/[\\%_]/g, (char) => `\\${char}`);
}

function buildSavedKeywordWhere(params: {
  projectId: string;
  search?: string;
  includeTerms?: string[];
  excludeTerms?: string[];
  minVolume?: number | null;
  maxVolume?: number | null;
  minCpc?: number | null;
  maxCpc?: number | null;
  minDifficulty?: number | null;
  maxDifficulty?: number | null;
  tagIds?: string[];
}) {
  const clauses: SQL[] = [eq(savedKeywords.projectId, params.projectId)];
  const search = params.search?.trim();
  if (search) {
    clauses.push(
      sql`lower(${savedKeywords.keyword}) like ${`%${escapeLike(search.toLocaleLowerCase())}%`} escape '\\'`,
    );
  }
  for (const term of params.includeTerms ?? []) {
    const trimmed = term.trim();
    if (!trimmed) continue;
    clauses.push(
      sql`lower(${savedKeywords.keyword}) like ${`%${escapeLike(trimmed.toLocaleLowerCase())}%`} escape '\\'`,
    );
  }
  for (const term of params.excludeTerms ?? []) {
    const trimmed = term.trim();
    if (!trimmed) continue;
    clauses.push(
      sql`lower(${savedKeywords.keyword}) not like ${`%${escapeLike(trimmed.toLocaleLowerCase())}%`} escape '\\'`,
    );
  }
  if (params.minVolume != null) {
    clauses.push(gte(keywordMetrics.searchVolume, params.minVolume));
  }
  if (params.maxVolume != null) {
    clauses.push(lte(keywordMetrics.searchVolume, params.maxVolume));
  }
  if (params.minCpc != null) {
    clauses.push(gte(keywordMetrics.cpc, params.minCpc));
  }
  if (params.maxCpc != null) {
    clauses.push(lte(keywordMetrics.cpc, params.maxCpc));
  }
  if (params.minDifficulty != null) {
    clauses.push(gte(keywordMetrics.keywordDifficulty, params.minDifficulty));
  }
  if (params.maxDifficulty != null) {
    clauses.push(lte(keywordMetrics.keywordDifficulty, params.maxDifficulty));
  }
  if (params.tagIds && params.tagIds.length > 0) {
    clauses.push(
      sql`exists (
        select 1
        from ${savedKeywordTagAssignments}
        where ${savedKeywordTagAssignments.savedKeywordId} = ${savedKeywords.id}
        and ${inArray(savedKeywordTagAssignments.tagId, params.tagIds)}
      )`,
    );
  }
  return and(...clauses);
}

function buildSavedKeywordOrderBy(
  sort: SavedKeywordSortField = "createdAt",
  order: "asc" | "desc" = "desc",
) {
  const direction = order === "asc" ? asc : desc;
  switch (sort) {
    case "keyword":
      return direction(savedKeywords.keyword);
    case "searchVolume":
      return direction(keywordMetrics.searchVolume);
    case "cpc":
      return direction(keywordMetrics.cpc);
    case "competition":
      return direction(keywordMetrics.competition);
    case "keywordDifficulty":
      return direction(keywordMetrics.keywordDifficulty);
    case "fetchedAt":
      return direction(keywordMetrics.fetchedAt);
    case "createdAt":
    default:
      return direction(savedKeywords.createdAt);
  }
}

async function listSavedKeywordsByProject(
  params: SavedKeywordsListParams,
): Promise<{
  rows: SavedKeywordListRow[];
  totalCount: number;
  tags: (SavedKeywordTagRecord & { keywordCount: number })[];
}> {
  const [{ tagIds, emptyTagNameMatch }, tags] = await Promise.all([
    SavedKeywordTagsRepository.getTagFilterIds(params),
    SavedKeywordTagsRepository.listSavedKeywordTagsByProject(params.projectId),
  ]);

  if (emptyTagNameMatch) {
    return { rows: [], totalCount: 0, tags };
  }

  const where = buildSavedKeywordWhere({
    projectId: params.projectId,
    search: params.search,
    includeTerms: params.includeTerms,
    excludeTerms: params.excludeTerms,
    minVolume: params.minVolume,
    maxVolume: params.maxVolume,
    minCpc: params.minCpc,
    maxCpc: params.maxCpc,
    minDifficulty: params.minDifficulty,
    maxDifficulty: params.maxDifficulty,
    tagIds,
  });

  const metricJoin = and(
    eq(keywordMetrics.keyword, savedKeywords.keyword),
    eq(keywordMetrics.projectId, savedKeywords.projectId),
    eq(keywordMetrics.locationCode, savedKeywords.locationCode),
    eq(keywordMetrics.languageCode, savedKeywords.languageCode),
  );

  const [{ value: totalCount } = { value: 0 }] = await db
    .select({ value: count() })
    .from(savedKeywords)
    .leftJoin(keywordMetrics, metricJoin)
    .where(where);

  const baseQuery = db
    .select({ row: savedKeywords, metric: keywordMetrics })
    .from(savedKeywords)
    .leftJoin(keywordMetrics, metricJoin)
    .where(where)
    .orderBy(
      buildSavedKeywordOrderBy(params.sort, params.order),
      asc(savedKeywords.id),
    );

  const rows =
    params.pageSize == null
      ? await baseQuery
      : await baseQuery
          .limit(params.pageSize)
          .offset(((params.page ?? 1) - 1) * params.pageSize);
  const tagsByKeywordId =
    await SavedKeywordTagsRepository.listTagsBySavedKeywordIds(
      params.projectId,
      rows.map(({ row }) => row.id),
    );

  return {
    totalCount,
    tags,
    rows: rows.map(({ row, metric }) => ({
      row,
      metric,
      tags: tagsByKeywordId.get(row.id) ?? [],
    })),
  };
}

// Saved keywords across every project the organization owns.
async function countSavedKeywordsForOrganization(
  organizationId: string,
): Promise<number> {
  const [row] = await db
    .select({ value: count() })
    .from(savedKeywords)
    .innerJoin(projects, eq(projects.id, savedKeywords.projectId))
    .where(eq(projects.organizationId, organizationId));
  return row?.value ?? 0;
}

async function listSavedKeywordRowsByKeywords(params: {
  projectId: string;
  keywords: string[];
  locationCode: number;
  languageCode: string;
}) {
  const rows: SavedKeywordRecord[] = [];
  for (let i = 0; i < params.keywords.length; i += QUERY_CHUNK_SIZE) {
    const chunk = params.keywords.slice(i, i + QUERY_CHUNK_SIZE);
    rows.push(
      ...(await db
        .select()
        .from(savedKeywords)
        .where(
          and(
            eq(savedKeywords.projectId, params.projectId),
            eq(savedKeywords.locationCode, params.locationCode),
            eq(savedKeywords.languageCode, params.languageCode),
            inArray(savedKeywords.keyword, chunk),
          ),
        )),
    );
  }
  return rows;
}

// D1 caps bound parameters at 100 per statement; leave headroom for the
// projectId filter.
const QUERY_CHUNK_SIZE = 80;
const DELETE_CHUNK_SIZE = 90;

async function removeSavedKeywords(
  savedKeywordIds: string[],
  projectId: string,
) {
  let deletedCount = 0;
  for (let i = 0; i < savedKeywordIds.length; i += DELETE_CHUNK_SIZE) {
    const chunk = savedKeywordIds.slice(i, i + DELETE_CHUNK_SIZE);
    const deleted = await db
      .delete(savedKeywords)
      .where(
        and(
          inArray(savedKeywords.id, chunk),
          eq(savedKeywords.projectId, projectId),
        ),
      )
      .returning({ id: savedKeywords.id });
    deletedCount += deleted.length;
  }
  return deletedCount;
}

export const KeywordResearchRepository = {
  upsertKeywordMetrics,
  countSavedKeywords,
  saveKeywordsToProject,
  countSavedKeywordsForOrganization,
  listSavedKeywordRowsByKeywords,
  listSavedKeywordsByProject,
  addTagsToSavedKeywords: SavedKeywordTagsRepository.addTagsToSavedKeywords,
  replaceTagsForSavedKeywords:
    SavedKeywordTagsRepository.replaceTagsForSavedKeywords,
  removeTagsFromSavedKeywords:
    SavedKeywordTagsRepository.removeTagsFromSavedKeywords,
  removeAllTagsFromSavedKeywords:
    SavedKeywordTagsRepository.removeAllTagsFromSavedKeywords,
  updateSavedKeywordTag: SavedKeywordTagsRepository.updateSavedKeywordTag,
  deleteSavedKeywordTag: SavedKeywordTagsRepository.deleteSavedKeywordTag,
  removeSavedKeywords,
} as const;
