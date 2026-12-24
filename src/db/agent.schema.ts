import {
  sqliteTable,
  text,
  integer,
  index,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";
import { projects } from "./app.schema";
import { user } from "./better-auth-schema";
import type { AgentRating, TurnStatus } from "@/types/schemas/agent";

export const agentThreads = sqliteTable(
  "agent_threads",
  {
    id: text("id").primaryKey(),
    projectId: text("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    suggestionPosition: integer("suggestion_position"),
    suggestionStartedAt: text("suggestion_started_at"),
    suggestedQuestion: text("suggested_question"),
  },
  (table) => [
    index("agent_threads_owner_idx").on(table.projectId, table.userId),
  ],
);

export const agentTurns = sqliteTable(
  "agent_turns",
  {
    id: text("id").primaryKey(),
    threadId: text("thread_id")
      .notNull()
      .references(() => agentThreads.id, { onDelete: "cascade" }),
    position: integer("position").notNull(),
    question: text("question").notNull(),
    answer: text("answer").notNull(),
    status: text("status").$type<TurnStatus>().notNull(),
    activity: text("activity").notNull(),
    rating: text("rating").$type<AgentRating>(),
    pendingAction: text("pending_action"),
    error: text("error"),
    startedAt: text("started_at"),
    updatedAt: text("updated_at").notNull(),
  },
  (table) => [
    uniqueIndex("agent_turns_position_idx").on(table.threadId, table.position),
  ],
);
