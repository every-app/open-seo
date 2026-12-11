import { sql } from "drizzle-orm";
import { sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";
import { projects } from "./app.schema";

// A project's Umami or Plausible site, an alternative to the GA4 connection.
// `secret` (the Umami password or the Plausible API key) is encrypted and
// never returned to the client.
export const analyticsConnections = sqliteTable(
  "analytics_connections",
  {
    id: text("id").primaryKey(),
    projectId: text("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    provider: text("provider", { enum: ["umami", "plausible"] }).notNull(),
    baseUrl: text("base_url").notNull(),
    // The Umami website id or the Plausible site_id (the site's domain).
    siteId: text("site_id").notNull(),
    // Umami only.
    username: text("username"),
    secret: text("secret").notNull(),
    connectedByUserId: text("connected_by_user_id").notNull(),
    createdAt: text("created_at")
      .notNull()
      .default(sql`(current_timestamp)`),
    updatedAt: text("updated_at")
      .notNull()
      .default(sql`(current_timestamp)`),
  },
  (table) => [
    uniqueIndex("analytics_connections_project_idx").on(table.projectId),
  ],
);
