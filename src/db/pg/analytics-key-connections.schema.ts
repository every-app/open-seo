import { sql } from "drizzle-orm";
import { index, pgTable, text, uniqueIndex } from "drizzle-orm/pg-core";
import { projects } from "./app.schema";
import { organization } from "./better-auth-schema";
import type { ApiKeyAnalyticsProvider } from "@/shared/analytics";

const isoNow = sql`to_char(now() AT TIME ZONE 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`;

// Keep this definition structurally identical to ../analytics-key-connections.schema.ts.
export const analyticsKeyConnections = pgTable(
  "analytics_key_connections",
  {
    id: text("id").primaryKey(),
    projectId: text("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    provider: text("provider").$type<ApiKeyAnalyticsProvider>().notNull(),
    host: text("host").notNull(),
    encryptedApiKey: text("encrypted_api_key"),
    apiKeyHint: text("api_key_hint"),
    siteId: text("site_id").notNull(),
    siteName: text("site_name").notNull(),
    timeZone: text("time_zone").notNull(),
    connectedByUserId: text("connected_by_user_id").notNull(),
    createdAt: text("created_at").notNull().default(isoNow),
    updatedAt: text("updated_at").notNull().default(isoNow),
  },
  (table) => [
    uniqueIndex("analytics_key_connections_project_provider_idx").on(
      table.projectId,
      table.provider,
    ),
    index("analytics_key_connections_organization_idx").on(
      table.organizationId,
    ),
  ],
);
