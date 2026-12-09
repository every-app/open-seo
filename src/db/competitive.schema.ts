import { sql } from "drizzle-orm";
import {
  index,
  integer,
  real,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";
import { projects } from "./app.schema";

export const competitiveRivals = sqliteTable(
  "competitive_rivals",
  {
    id: text("id").primaryKey(),
    projectId: text("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    domain: text("domain").notNull(),
    kind: text("kind", {
      enum: ["direct", "retailer", "publisher", "other"],
    }).notNull(),
    createdAt: text("created_at")
      .notNull()
      .default(sql`(strftime('%Y-%m-%dT%H:%M:%fZ','now'))`),
  },
  (table) => [
    uniqueIndex("competitive_rivals_project_domain_idx").on(
      table.projectId,
      table.domain,
    ),
  ],
);

export const topicClusters = sqliteTable(
  "topic_clusters",
  {
    id: text("id").primaryKey(),
    projectId: text("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    targetUrl: text("target_url"),
    createdAt: text("created_at")
      .notNull()
      .default(sql`(strftime('%Y-%m-%dT%H:%M:%fZ','now'))`),
  },
  (table) => [index("topic_clusters_project_idx").on(table.projectId)],
);

export const clusterKeywords = sqliteTable(
  "cluster_keywords",
  {
    id: text("id").primaryKey(),
    projectId: text("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    clusterId: text("cluster_id")
      .notNull()
      .references(() => topicClusters.id, { onDelete: "cascade" }),
    keyword: text("keyword").notNull(),
  },
  (table) => [
    uniqueIndex("cluster_keywords_cluster_keyword_idx").on(
      table.clusterId,
      table.keyword,
    ),
  ],
);

export const competitiveRuns = sqliteTable(
  "competitive_runs",
  {
    id: text("id").primaryKey(),
    projectId: text("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    locationCode: integer("location_code").notNull(),
    languageCode: text("language_code").notNull(),
    rowDepth: integer("row_depth").notNull(),
    status: text("status", {
      enum: ["running", "complete", "error"],
    }).notNull(),
    estimatedCredits: integer("estimated_credits").notNull(),
    source: text("source").notNull(),
    startedAt: text("started_at").notNull(),
    completedAt: text("completed_at"),
  },
  (table) => [
    index("competitive_runs_project_started_idx").on(
      table.projectId,
      table.startedAt,
    ),
  ],
);

export const competitiveRunDomains = sqliteTable(
  "competitive_run_domains",
  {
    id: text("id").primaryKey(),
    projectId: text("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    runId: text("run_id")
      .notNull()
      .references(() => competitiveRuns.id, { onDelete: "cascade" }),
    domain: text("domain").notNull(),
    isOwn: integer("is_own").notNull(),
    kind: text("kind"),
  },
  (table) => [
    uniqueIndex("competitive_run_domains_run_domain_idx").on(
      table.runId,
      table.domain,
    ),
  ],
);

export const competitiveRunKeywords = sqliteTable(
  "competitive_run_keywords",
  {
    id: text("id").primaryKey(),
    projectId: text("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    runId: text("run_id")
      .notNull()
      .references(() => competitiveRuns.id, { onDelete: "cascade" }),
    clusterId: text("cluster_id").notNull(),
    clusterName: text("cluster_name").notNull(),
    targetUrl: text("target_url"),
    keyword: text("keyword").notNull(),
  },
  (table) => [
    uniqueIndex("competitive_run_keywords_run_cluster_keyword_idx").on(
      table.runId,
      table.clusterId,
      table.keyword,
    ),
  ],
);

export const competitiveObservations = sqliteTable(
  "competitive_observations",
  {
    id: text("id").primaryKey(),
    projectId: text("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    runId: text("run_id")
      .notNull()
      .references(() => competitiveRuns.id, { onDelete: "cascade" }),
    domain: text("domain").notNull(),
    keyword: text("keyword").notNull(),
    position: integer("position"),
    url: text("url"),
    searchVolume: integer("search_volume"),
    difficulty: integer("difficulty"),
    traffic: real("traffic"),
    observedAt: text("observed_at").notNull(),
  },
  (table) => [
    uniqueIndex("competitive_observations_run_domain_keyword_idx").on(
      table.runId,
      table.domain,
      table.keyword,
    ),
    index("competitive_observations_project_run_idx").on(
      table.projectId,
      table.runId,
    ),
  ],
);
