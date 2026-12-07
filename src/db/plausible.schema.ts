import { sql } from "drizzle-orm";
import { index, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";
import { projects } from "./app.schema";
import { organization } from "./better-auth-schema";

// Plausible site per project. The Stats API key is encrypted with the Better
// Auth secret and never leaves the server.
export const plausibleConnections = sqliteTable(
  "plausible_connections",
  {
    id: text("id").primaryKey(),
    projectId: text("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    // https://plausible.io, or a self-hosted Community Edition origin.
    baseUrl: text("base_url").notNull(),
    siteId: text("site_id").notNull(),
    encryptedApiKey: text("encrypted_api_key").notNull(),
    connectedByUserId: text("connected_by_user_id").notNull(),
    createdAt: text("created_at")
      .notNull()
      .default(sql`(current_timestamp)`),
    updatedAt: text("updated_at")
      .notNull()
      .default(sql`(current_timestamp)`),
  },
  (table) => [
    uniqueIndex("plausible_connections_project_idx").on(table.projectId),
    index("plausible_connections_organization_idx").on(table.organizationId),
  ],
);
