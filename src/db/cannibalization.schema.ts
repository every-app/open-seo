import { sql } from "drizzle-orm";
import { sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";
import { projects } from "./app.schema";

export const cannibalizationCases = sqliteTable(
  "cannibalization_cases",
  {
    id: text("id").primaryKey(),
    projectId: text("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    query: text("query").notNull(),
    classification: text("classification", {
      enum: [
        "probable_conflict",
        "legitimate_overlap",
        "technical_duplicate",
        "inconclusive",
      ],
    }).notNull(),
    primaryUrl: text("primary_url"),
    notes: text("notes").notNull(),
    reviewedByUserId: text("reviewed_by_user_id").notNull(),
    updatedAt: text("updated_at")
      .notNull()
      .default(sql`(strftime('%Y-%m-%dT%H:%M:%fZ','now'))`),
  },
  (table) => [
    uniqueIndex("cannibalization_cases_project_query_idx").on(
      table.projectId,
      table.query,
    ),
  ],
);
