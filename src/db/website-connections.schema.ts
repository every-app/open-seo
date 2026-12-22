import { sql } from "drizzle-orm";
import { index, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";
import { agentTurns } from "./agent.schema";
import { projects } from "./app.schema";
import { user } from "./better-auth-schema";
import type { WebsiteChangeStatus, WebsiteProvider } from "@/shared/websites";

// A member's sign-in to a website builder, for one project. Private to that
// member, like their agent chat. One row per project, member and provider.
export const websiteConnections = sqliteTable(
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
    // The OAuth client and tokens as the MCP client library stores them,
    // encrypted with BETTER_AUTH_SECRET. Null once the provider refuses them.
    encryptedGrant: text("encrypted_grant"),
    // The one site the agent may read. A sign-in can reach every site on the
    // account, so nothing is read until the member picks one.
    siteId: text("site_id"),
    siteName: text("site_name"),
    siteUrl: text("site_url"),
    createdAt: text("created_at")
      .notNull()
      .default(sql`(current_timestamp)`),
    updatedAt: text("updated_at")
      .notNull()
      .default(sql`(current_timestamp)`),
  },
  (table) => [
    uniqueIndex("website_connections_owner_provider_idx").on(
      table.projectId,
      table.userId,
      table.provider,
    ),
  ],
);

// A change the agent suggested in a reply. Nothing reaches the site until the
// member applies it, and then only what `preview` showed them.
export const websiteChanges = sqliteTable(
  "website_changes",
  {
    id: text("id").primaryKey(),
    turnId: text("turn_id")
      .notNull()
      .references(() => agentTurns.id, { onDelete: "cascade" }),
    provider: text("provider").$type<WebsiteProvider>().notNull(),
    siteId: text("site_id").notNull(),
    // The agent tool that suggested it, and the input it was given, as JSON.
    action: text("action").notNull(),
    input: text("input").notNull(),
    // What the card shows, as JSON. Compared with the site again on Apply.
    preview: text("preview").notNull(),
    status: text("status").$type<WebsiteChangeStatus>().notNull(),
    message: text("message"),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
  },
  (table) => [index("website_changes_turn_idx").on(table.turnId)],
);
