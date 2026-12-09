import { and, desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { runBatch } from "@/db/runBatch";
import {
  clusterKeywords,
  competitiveObservations,
  competitiveRivals,
  competitiveRuns,
  competitiveRunDomains,
  competitiveRunKeywords,
  topicClusters,
} from "@/db/schema";
import type { RankingObservation } from "@/shared/competitive-gap";

async function setup(projectId: string) {
  const [rivals, clusters, keywords] = await Promise.all([
    db
      .select()
      .from(competitiveRivals)
      .where(eq(competitiveRivals.projectId, projectId))
      .orderBy(competitiveRivals.domain),
    db
      .select()
      .from(topicClusters)
      .where(eq(topicClusters.projectId, projectId))
      .orderBy(topicClusters.name),
    db
      .select()
      .from(clusterKeywords)
      .where(eq(clusterKeywords.projectId, projectId))
      .orderBy(clusterKeywords.keyword),
  ]);
  return {
    rivals,
    clusters: clusters.map((cluster) => ({
      ...cluster,
      keywords: keywords
        .filter((row) => row.clusterId === cluster.id)
        .map((row) => row.keyword),
    })),
  };
}

async function addRival(input: {
  projectId: string;
  domain: string;
  kind: "direct" | "retailer" | "publisher" | "other";
}) {
  const id = crypto.randomUUID();
  await db
    .insert(competitiveRivals)
    .values({ id, ...input, createdAt: new Date().toISOString() });
  return id;
}

async function removeRival(projectId: string, id: string) {
  await db
    .delete(competitiveRivals)
    .where(
      and(
        eq(competitiveRivals.projectId, projectId),
        eq(competitiveRivals.id, id),
      ),
    );
}

async function addCluster(input: {
  projectId: string;
  name: string;
  targetUrl: string | null;
  keywords: string[];
}) {
  const id = crypto.randomUUID();
  await runBatch((tx) => [
    tx.insert(topicClusters).values({
      id,
      projectId: input.projectId,
      name: input.name,
      targetUrl: input.targetUrl,
      createdAt: new Date().toISOString(),
    }),
    ...input.keywords.map((keyword) =>
      tx.insert(clusterKeywords).values({
        id: crypto.randomUUID(),
        projectId: input.projectId,
        clusterId: id,
        keyword,
      }),
    ),
  ]);
  return id;
}

async function removeCluster(projectId: string, id: string) {
  await db
    .delete(topicClusters)
    .where(
      and(eq(topicClusters.projectId, projectId), eq(topicClusters.id, id)),
    );
}

async function createRun(input: {
  id: string;
  projectId: string;
  locationCode: number;
  languageCode: string;
  rowDepth: number;
  estimatedCredits: number;
}) {
  await db.insert(competitiveRuns).values({
    ...input,
    status: "running",
    source: "DataForSEO Labs ranked_keywords",
    startedAt: new Date().toISOString(),
    completedAt: null,
  });
}

async function snapshotScope(input: {
  projectId: string;
  runId: string;
  domains: Array<{ domain: string; isOwn: boolean; kind: string | null }>;
  keywords: Array<{
    clusterId: string;
    clusterName: string;
    targetUrl: string | null;
    keyword: string;
  }>;
}) {
  const statements = [
    ...input.domains.map((row) => ({ table: "domain" as const, row })),
    ...input.keywords.map((row) => ({ table: "keyword" as const, row })),
  ];
  for (let offset = 0; offset < statements.length; offset += 20) {
    await runBatch((tx) =>
      statements.slice(offset, offset + 20).map((item) =>
        item.table === "domain"
          ? tx.insert(competitiveRunDomains).values({
              id: crypto.randomUUID(),
              projectId: input.projectId,
              runId: input.runId,
              domain: item.row.domain,
              isOwn: item.row.isOwn ? 1 : 0,
              kind: item.row.kind,
            })
          : tx.insert(competitiveRunKeywords).values({
              id: crypto.randomUUID(),
              projectId: input.projectId,
              runId: input.runId,
              ...item.row,
            }),
      ),
    );
  }
}

async function appendObservations(
  projectId: string,
  runId: string,
  observations: RankingObservation[],
) {
  for (let offset = 0; offset < observations.length; offset += 20) {
    const chunk = observations.slice(offset, offset + 20);
    await runBatch((tx) =>
      chunk.map((row) =>
        tx
          .insert(competitiveObservations)
          .values({ id: crypto.randomUUID(), projectId, runId, ...row }),
      ),
    );
  }
}

async function finishRun(
  projectId: string,
  id: string,
  status: "complete" | "error",
) {
  await db
    .update(competitiveRuns)
    .set({ status, completedAt: new Date().toISOString() })
    .where(
      and(eq(competitiveRuns.projectId, projectId), eq(competitiveRuns.id, id)),
    );
}

async function latestRun(projectId: string) {
  const [run] = await db
    .select()
    .from(competitiveRuns)
    .where(
      and(
        eq(competitiveRuns.projectId, projectId),
        eq(competitiveRuns.status, "complete"),
      ),
    )
    .orderBy(desc(competitiveRuns.startedAt))
    .limit(1);
  return run ?? null;
}

async function latestAttempt(projectId: string) {
  const [run] = await db
    .select()
    .from(competitiveRuns)
    .where(eq(competitiveRuns.projectId, projectId))
    .orderBy(desc(competitiveRuns.startedAt))
    .limit(1);
  return run ?? null;
}

async function listObservations(projectId: string, runId: string) {
  return db
    .select({
      domain: competitiveObservations.domain,
      keyword: competitiveObservations.keyword,
      position: competitiveObservations.position,
      url: competitiveObservations.url,
      searchVolume: competitiveObservations.searchVolume,
      difficulty: competitiveObservations.difficulty,
      traffic: competitiveObservations.traffic,
      observedAt: competitiveObservations.observedAt,
    })
    .from(competitiveObservations)
    .where(
      and(
        eq(competitiveObservations.projectId, projectId),
        eq(competitiveObservations.runId, runId),
      ),
    );
}

async function runScope(projectId: string, runId: string) {
  const [domains, keywords] = await Promise.all([
    db
      .select()
      .from(competitiveRunDomains)
      .where(
        and(
          eq(competitiveRunDomains.projectId, projectId),
          eq(competitiveRunDomains.runId, runId),
        ),
      ),
    db
      .select()
      .from(competitiveRunKeywords)
      .where(
        and(
          eq(competitiveRunKeywords.projectId, projectId),
          eq(competitiveRunKeywords.runId, runId),
        ),
      ),
  ]);
  return { domains, keywords };
}

export const CompetitiveRepository = {
  setup,
  addRival,
  removeRival,
  addCluster,
  removeCluster,
  createRun,
  snapshotScope,
  appendObservations,
  finishRun,
  latestRun,
  latestAttempt,
  listObservations,
  runScope,
};
