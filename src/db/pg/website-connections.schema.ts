import { sql } from "drizzle-orm";
import { index, pgTable, text, uniqueIndex } from "drizzle-orm/pg-core";
import { agentTurns } from "./agent.schema";
import { projects } from "./app.schema";
import { user } from "./better-auth-schema";
import type { WebsiteChangeStatus, WebsiteProvider } from "@/shared/websites";

const isoNow = sql`to_char(now() AT TIME ZONE 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`;

// Keep this definition structurally identical to ../website-connections.schema.ts.
export const websiteConnections = pgTable(
  "website_connections",
  {
    id: text("id").primaryKey(),
    projectId: text("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    provider: text("provider").$type<WebsiteProvider>().notNull(),
    encryptedGrant: text("encrypted_grant"),
    siteId: text("site_id"),
    siteName: text("site_name"),
    siteUrl: text("site_url"),
    createdAt: text("created_at").notNull().default(isoNow),
    updatedAt: text("updated_at").notNull().default(isoNow),
  },
  (table) => [
    uniqueIndex("website_connections_owner_provider_idx").on(
      table.projectId,
      table.userId,
      table.provider,
    ),
  ],
);

export const websiteChanges = pgTable(
  "website_changes",
  {
    id: text("id").primaryKey(),
    turnId: text("turn_id")
      .notNull()
      .references(() => agentTurns.id, { onDelete: "cascade" }),
    provider: text("provider").$type<WebsiteProvider>().notNull(),
    siteId: text("site_id").notNull(),
    action: text("action").notNull(),
    input: text("input").notNull(),
    preview: text("preview").notNull(),
    status: text("status").$type<WebsiteChangeStatus>().notNull(),
    message: text("message"),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
  },
  (table) => [index("website_changes_turn_idx").on(table.turnId)],
);
