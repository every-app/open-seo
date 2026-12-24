import { sql } from "drizzle-orm";
import { index, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";
import { projects } from "./app.schema";
import { organization } from "./better-auth-schema";
import type { ApiKeyAnalyticsProvider } from "@/shared/analytics";

// The site a project reads from an analytics provider that connects with an
// API key (PostHog, and the providers after it). One row per project and
// provider. The key lives on the row, encrypted with BETTER_AUTH_SECRET,
// except behind an Every App gateway, which holds its own key.
export const analyticsKeyConnections = sqliteTable(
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
    // A cloud origin such as https://us.posthog.com, or a self-hosted origin.
    host: text("host").notNull(),
    // Null behind an Every App gateway.
    encryptedApiKey: text("encrypted_api_key"),
    // The key's last four characters, to tell keys apart without decrypting.
    apiKeyHint: text("api_key_hint"),
    // The provider's id and name for what the project reads: a PostHog
    // project, an Umami website, a Plausible or Rybbit site.
    siteId: text("site_id").notNull(),
    siteName: text("site_name").notNull(),
    timeZone: text("time_zone").notNull(),
    connectedByUserId: text("connected_by_user_id").notNull(),
    createdAt: text("created_at")
      .notNull()
      .default(sql`(current_timestamp)`),
    updatedAt: text("updated_at")
      .notNull()
      .default(sql`(current_timestamp)`),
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
