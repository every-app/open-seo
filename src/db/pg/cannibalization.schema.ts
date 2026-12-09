import { sql } from "drizzle-orm";
import { pgTable, text, uniqueIndex } from "drizzle-orm/pg-core";
import { projects } from "./app.schema";

const isoNow = sql`to_char(now() AT TIME ZONE 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`;

export const cannibalizationCases = pgTable(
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
    updatedAt: text("updated_at").notNull().default(isoNow),
  },
  (table) => [
    uniqueIndex("cannibalization_cases_project_query_idx").on(
      table.projectId,
      table.query,
    ),
  ],
);
