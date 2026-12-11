/* eslint-disable max-lines -- application table declarations */
import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  index,
  integer,
  pgTable,
  real,
  serial,
  text,
  uniqueIndex,
  primaryKey,
} from "drizzle-orm/pg-core";
import { WeeklyReportSendStatus } from "@/shared/weekly-report";
import { invitation, member, organization, user } from "./better-auth-schema";
import type { AnalyticsProvider } from "@/shared/analytics";

// Timestamps are stored as *text* (same column shape as the SQLite schema).
// Postgres `timestamptz` would be parsed back into a JS Date by postgres-js
// (even with drizzle `mode:"string"`), silently breaking the lexicographic
// string comparisons the app does on timestamps. `isoNow` matches the format of
// `new Date().toISOString()`, so within a Postgres deployment DB-defaulted and
// app-written values sort together.
//
// NOTE: this is NOT byte-for-byte equal to the SQLite default, which uses
// `current_timestamp` (`YYYY-MM-DD HH:MM:SS`, space-separated, no millis/Z).
// Each backend is internally consistent, but a one-time D1→Postgres data
// migration MUST rewrite legacy timestamp text into this ISO format (tracked as
// the deferred timestamp backfill).
const isoNow = sql`to_char(now() AT TIME ZONE 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`;
const timestampColumn = (name: string) => text(name);

export const userOnboardingAnswers = pgTable(
  "user_onboarding_answers",
  {
    userId: text("user_id")
      .primaryKey()
      .references(() => user.id, { onDelete: "cascade" }),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    interestedFeatures: text("interested_features").notNull().default("[]"),
    workFor: text("work_for"),
    clientWebsiteCount: text("client_website_count"),
    foundVia: text("found_via"),
    mcpSetupIntent: text("mcp_setup_intent"),
    completedAt: timestampColumn("completed_at"),
    // Set when the user dismisses (or acts on) the one-time "connect Search
    // Console" nudge shown to people who finished onboarding before the GSC
    // step existed. Null = never shown/dismissed.
    gscNudgeDismissedAt: timestampColumn("gsc_nudge_dismissed_at"),
    // Set the first time SEO Wrapped opens for this user, from the one-time
    // popup or its page, so the popup never shows again on any project.
    seoWrappedSeenAt: timestampColumn("seo_wrapped_seen_at"),
    createdAt: timestampColumn("created_at").notNull().default(isoNow),
    updatedAt: timestampColumn("updated_at").notNull().default(isoNow),
  },
  (table) => [
    index("user_onboarding_answers_organization_idx").on(table.organizationId),
  ],
);

// Where a hosted signup came from: whether an AI agent sent them, and the UTM
// tags (paid ads, AI chat links, shared reports) carried onto the sign-up
// link. Campaign-level tags only: no click ids or other per-person ad
// identifiers. One row per hosted signup since this was recorded; older rows
// exist only for paid-social ads.
export const userSignupCampaigns = pgTable("user_signup_campaigns", {
  userId: text("user_id")
    .primaryKey()
    .references(() => user.id, { onDelete: "cascade" }),
  // Where the sign-up started: "mcp" when an AI agent's connection drove it
  // (straight from its connect window, or by claiming a guest account an
  // agent made), else "app". Null on rows saved before it was recorded.
  entry: text("entry"),
  // Whether an mcp sign-up used a guest account first.
  wasGuest: boolean("was_guest"),
  // The agent behind an mcp sign-up, from where its connection sends the code
  // back: a host (claude.ai, chatgpt.com), "localhost" for a CLI, or a desktop
  // app's URL scheme (cursor).
  agent: text("agent"),
  utmMedium: text("utm_medium"),
  utmSource: text("utm_source"),
  utmCampaign: text("utm_campaign"),
  utmContent: text("utm_content"),
});

// A guest account created when someone connects an AI agent over MCP without
// signing up (src/server/auth/guest-accounts.ts). The row outlives the guest
// user on purpose: user_id is not a foreign key, so claiming or deleting the
// guest keeps the row, and the per-IP guest limit keeps counting it. ip_hash
// is a keyed hash of the client IP, never the raw address. Each guest takes
// the next slot for its IP, and the unique (ip_hash, slot) index is what
// enforces the limit: concurrent requests that all counted the same guests
// pick the same slot, and only one insert lands.
export const guestAccounts = pgTable(
  "guest_accounts",
  {
    userId: text("user_id").primaryKey(),
    ipHash: text("ip_hash").notNull(),
    slot: integer("slot").notNull().default(0),
    // Random secret in the claim cookie that the connect page leaves in the
    // browser, which hands the guest's organization to whoever signs in there.
    claimToken: text("claim_token").notNull().unique(),
    // The agent that made the guest, as in user_signup_campaigns.agent.
    agent: text("agent"),
    // The account that claimed the guest. The guest user is deleted then, so
    // the agent's connection, still issued to the guest, acts as this user.
    claimedByUserId: text("claimed_by_user_id").references(() => user.id, {
      onDelete: "set null",
    }),
    createdAt: text("created_at").notNull(),
  },
  (table) => [
    uniqueIndex("guest_accounts_ip_hash_slot_idx").on(table.ipHash, table.slot),
  ],
);

// A self-serve account deletion the user asked for. Sign-in is blocked while
// the row exists; the daily cron erases the account once deleteAfter passes
// (src/server/account-deletion). Both timestamps are ISO strings written by
// the app, so they compare the same way on both dialects.
export const accountDeletionRequests = pgTable(
  "account_deletion_requests",
  {
    userId: text("user_id")
      .primaryKey()
      .references(() => user.id, { onDelete: "cascade" }),
    requestedAt: text("requested_at").notNull(),
    deleteAfter: text("delete_after").notNull(),
  },
  (table) => [
    index("account_deletion_requests_delete_after_idx").on(table.deleteAfter),
  ],
);

// One row per user per week the weekly report cron handled them, claimed
// before any work so overlapping ticks never send twice. week_start is the
// Monday (UTC) of the send, YYYY-MM-DD.
export const weeklyReportSends = pgTable(
  "weekly_report_sends",
  {
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    weekStart: text("week_start").notNull(),
    // The project the report was about; null until one is chosen.
    projectId: text("project_id"),
    status: text("status", {
      enum: [
        WeeklyReportSendStatus.Sending,
        WeeklyReportSendStatus.Sent,
        WeeklyReportSendStatus.Skipped,
        WeeklyReportSendStatus.Failed,
      ],
    }).notNull(),
    updatedAt: text("updated_at").notNull(),
  },
  (table) => [primaryKey({ columns: [table.userId, table.weekStart] })],
);

// Projects for keyword research
export const projects = pgTable(
  "projects",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    // The name AI visibility looks for in answers. Null uses the project name.
    brandName: text("brand_name"),
    domain: text("domain"),
    // Default DataForSEO location/language for the project, set during
    // onboarding and reused by every project-scoped data call.
    locationCode: integer("location_code").notNull().default(2840),
    languageCode: text("language_code").notNull().default("en"),
    createdAt: timestampColumn("created_at").notNull().default(isoNow),
    // Soft delete: archived projects are hidden everywhere but their data
    // (keywords, rank tracking, audits) is preserved.
    archivedAt: timestampColumn("archived_at"),
    // The Prompt Research keywords from AI visibility setup, one
    // per line, most important first. Null until setup runs.
    aiResearchKeywords: text("ai_research_keywords"),
    // The IndexNow key the site hosts at /{key}.txt. Public by design, so it
    // is stored as plain text. Null until IndexNow is first used.
    indexnowKey: text("indexnow_key"),
    // The analytics source the dashboard and agents read when several are
    // connected. Null, or a provider that is no longer connected, means the
    // first connected one (AnalyticsConnectionService).
    analyticsProvider: text("analytics_provider").$type<AnalyticsProvider>(),
  },
  (table) => [
    // Only the auto-created Default/null-domain project is a singleton. This
    // guards the get-or-create race when several requests enter a new
    // organization at once (mirrors the SQLite schema). `tryCreateDefaultProject`
    // relies on this partial unique index for its onConflictDoNothing().
    uniqueIndex("projects_one_default_per_organization_idx")
      .on(table.organizationId)
      .where(
        sql`${table.name} = 'Default' AND ${table.domain} IS NULL AND ${table.archivedAt} IS NULL`,
      ),
    // Every project listing filters by organization; the partial-unique index
    // above only covers the Default-project row, so without this the org-scoped
    // list queries seq-scan. Per-org row counts are small, so the archived/
    // created_at ordering sorts cheaply on top of this single-column lookup.
    index("projects_organization_id_idx").on(table.organizationId),
  ],
);

// The projects a "member" teammate can open. Owners and admins open every
// project in the organization and have no rows here.
export const memberProjects = pgTable(
  "member_projects",
  {
    memberId: text("member_id")
      .notNull()
      .references(() => member.id, { onDelete: "cascade" }),
    projectId: text("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
  },
  (table) => [
    primaryKey({ columns: [table.memberId, table.projectId] }),
    index("member_projects_project_idx").on(table.projectId),
  ],
);

// The projects a pending "member" invitation grants, copied into
// member_projects when it is accepted.
export const invitationProjects = pgTable(
  "invitation_projects",
  {
    invitationId: text("invitation_id")
      .notNull()
      .references(() => invitation.id, { onDelete: "cascade" }),
    projectId: text("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
  },
  (table) => [
    primaryKey({ columns: [table.invitationId, table.projectId] }),
    index("invitation_projects_project_idx").on(table.projectId),
  ],
);

// User-saved keywords within a project. This is the canonical saved list.
export const savedKeywords = pgTable(
  "saved_keywords",
  {
    id: text("id").primaryKey(),
    projectId: text("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    keyword: text("keyword").notNull(),
    locationCode: integer("location_code").notNull().default(2840),
    languageCode: text("language_code").notNull().default("en"),
    createdAt: timestampColumn("created_at").notNull().default(isoNow),
  },
  (table) => [
    uniqueIndex("saved_keywords_unique_project_keyword_location_language").on(
      table.projectId,
      table.keyword,
      table.locationCode,
      table.languageCode,
    ),
    index("saved_keywords_project_created_idx").on(
      table.projectId,
      table.createdAt,
    ),
  ],
);

export const savedKeywordTags = pgTable(
  "saved_keyword_tags",
  {
    id: text("id").primaryKey(),
    projectId: text("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    normalizedName: text("normalized_name").notNull(),
    // Palette key (e.g. "blue", "rose"). Null = derive a stable color from the
    // tag id at render time. See src/shared/tag-colors.ts.
    color: text("color"),
    createdAt: timestampColumn("created_at").notNull().default(isoNow),
  },
  (table) => [
    uniqueIndex("saved_keyword_tags_project_normalized_name_idx").on(
      table.projectId,
      table.normalizedName,
    ),
    index("saved_keyword_tags_project_name_idx").on(
      table.projectId,
      table.name,
    ),
  ],
);

export const savedKeywordTagAssignments = pgTable(
  "saved_keyword_tag_assignments",
  {
    savedKeywordId: text("saved_keyword_id")
      .notNull()
      .references(() => savedKeywords.id, { onDelete: "cascade" }),
    tagId: text("tag_id")
      .notNull()
      .references(() => savedKeywordTags.id, { onDelete: "cascade" }),
    createdAt: timestampColumn("created_at").notNull().default(isoNow),
  },
  (table) => [
    uniqueIndex("saved_keyword_tag_assignments_unique_idx").on(
      table.savedKeywordId,
      table.tagId,
    ),
    // No standalone index on savedKeywordId — the unique index above has it as
    // its leftmost column, so it already serves savedKeywordId lookups.
    index("saved_keyword_tag_assignments_tag_idx").on(table.tagId),
  ],
);

// Latest cached metrics for a keyword within a project.
// This is joined onto savedKeywords when rendering the saved keyword list.
export const keywordMetrics = pgTable(
  "keyword_metrics",
  {
    id: serial("id").primaryKey(),
    projectId: text("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    keyword: text("keyword").notNull(),
    locationCode: integer("location_code").notNull(),
    languageCode: text("language_code").notNull().default("en"),
    searchVolume: integer("search_volume"),
    cpc: real("cpc"),
    competition: real("competition"),
    keywordDifficulty: integer("keyword_difficulty"),
    intent: text("intent"),
    monthlySearches: text("monthly_searches"),
    fetchedAt: timestampColumn("fetched_at").notNull().default(isoNow),
  },
  (table) => [
    uniqueIndex("keyword_metrics_unique_project_keyword_location_language").on(
      table.projectId,
      table.keyword,
      table.locationCode,
      table.languageCode,
    ),
    index("keyword_metrics_lookup_idx").on(
      table.projectId,
      table.keyword,
      table.locationCode,
      table.languageCode,
      table.fetchedAt,
    ),
  ],
);

// ============================================================================
// Rank Tracking tables
// ============================================================================

// One configuration per project+domain+location+language — defines what domain
// to track and how
export const rankTrackingConfigs = pgTable(
  "rank_tracking_configs",
  {
    id: text("id").primaryKey(),
    projectId: text("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    domain: text("domain").notNull(),
    locationCode: integer("location_code").notNull().default(2840),
    languageCode: text("language_code").notNull().default("en"),
    devices: text("devices", {
      enum: ["both", "desktop", "mobile"],
    })
      .notNull()
      .default("both"),
    serpDepth: integer("serp_depth").notNull(),
    scheduleInterval: text("schedule_interval", {
      enum: ["daily", "weekly", "monthly", "manual"],
    })
      .notNull()
      .default("weekly"),
    locationName: text("location_name"),
    isActive: boolean("is_active").notNull().default(true),
    lastCheckedAt: timestampColumn("last_checked_at"),
    nextCheckAt: timestampColumn("next_check_at"),
    lastSkipReason: text("last_skip_reason"),
    createdAt: timestampColumn("created_at").notNull().default(isoNow),
  },
  (table) => [
    index("rank_tracking_configs_project_active_created_idx").on(
      table.projectId,
      table.isActive,
      table.createdAt,
    ),
    uniqueIndex("rank_tracking_configs_national_idx")
      .on(table.projectId, table.domain, table.locationCode, table.languageCode)
      .where(sql`${table.locationName} IS NULL`),
    uniqueIndex("rank_tracking_configs_local_idx")
      .on(
        table.projectId,
        table.domain,
        table.locationCode,
        table.languageCode,
        table.locationName,
      )
      .where(sql`${table.locationName} IS NOT NULL`),
  ],
);

// Keywords tracked per domain config
export const rankTrackingKeywords = pgTable(
  "rank_tracking_keywords",
  {
    id: text("id").primaryKey(),
    configId: text("config_id")
      .notNull()
      .references(() => rankTrackingConfigs.id, { onDelete: "cascade" }),
    keyword: text("keyword").notNull(),
    // Keywords are lowercased on add unless this is set, in which case the
    // keyword is stored and searched exactly as typed. Google can return a
    // different SERP for "Nodex" than for "nodex".
    matchCase: boolean("match_case").notNull().default(false),
    searchVolume: integer("search_volume"),
    keywordDifficulty: integer("keyword_difficulty"),
    cpc: real("cpc"),
    metricsFetchedAt: timestampColumn("metrics_fetched_at"),
    // Set when a user pins the keyword to the top of the tracker's table.
    // Pins are shared by everyone in the project.
    pinnedAt: timestampColumn("pinned_at"),
    createdAt: timestampColumn("created_at").notNull().default(isoNow),
  },
  (table) => [
    uniqueIndex("rank_tracking_keywords_config_keyword_idx").on(
      table.configId,
      table.keyword,
    ),
  ],
);

// One row per check execution (manual or scheduled).
// A partial unique index on `config_id WHERE status IN ('pending','running')`
// enforces at most one in-flight run per config at the DB level, which is how
// duplicate-trigger protection is implemented — INSERT of a second pending run
// for the same config fails with a unique-constraint violation.
export const rankCheckRuns = pgTable(
  "rank_check_runs",
  {
    id: text("id").primaryKey(),
    configId: text("config_id")
      .notNull()
      .references(() => rankTrackingConfigs.id, { onDelete: "cascade" }),
    projectId: text("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    status: text("status", {
      enum: ["pending", "running", "completed", "failed"],
    })
      .notNull()
      .default("pending"),
    keywordsTotal: integer("keywords_total").notNull().default(0),
    keywordsChecked: integer("keywords_checked").notNull().default(0),
    isSubsetRun: boolean("is_subset_run").notNull().default(false),
    errorMessage: text("error_message"),
    startedAt: timestampColumn("started_at").notNull().default(isoNow),
    completedAt: timestampColumn("completed_at"),
  },
  (table) => [
    index("rank_check_runs_config_idx").on(table.configId, table.startedAt),
    index("rank_check_runs_project_idx").on(table.projectId, table.startedAt),
    uniqueIndex("rank_check_runs_one_active_per_config_idx")
      .on(table.configId)
      .where(sql`${table.status} IN ('pending', 'running')`),
  ],
);

// One row per keyword per device per check run
export const rankSnapshots = pgTable(
  "rank_snapshots",
  {
    id: serial("id").primaryKey(),
    runId: text("run_id")
      .notNull()
      .references(() => rankCheckRuns.id, { onDelete: "cascade" }),
    // No FK to rankTrackingKeywords — intentional. Historical snapshots are
    // preserved after a keyword is removed from tracking so users can still
    // see past position data for deleted keywords.
    trackingKeywordId: text("tracking_keyword_id").notNull(),
    keyword: text("keyword").notNull(),
    device: text("device", { enum: ["desktop", "mobile"] }).notNull(),
    position: integer("position"), // null = not found in top 20
    url: text("url"),
    serpFeatures: text("serp_features"), // JSON array of feature type strings
    checkedAt: timestampColumn("checked_at").notNull().default(isoNow),
  },
  (table) => [
    // No standalone index on runId — the unique index below has it as its
    // leftmost column, so it already serves runId lookups.
    index("rank_snapshots_keyword_device_idx").on(
      table.trackingKeywordId,
      table.device,
      table.checkedAt,
    ),
    uniqueIndex("rank_snapshots_run_keyword_device_idx").on(
      table.runId,
      table.trackingKeywordId,
      table.device,
    ),
  ],
);

// Dashboard activation milestones. Organization-scoped: MCP OAuth grants are
// user-level, so any member connecting an external MCP client satisfies the
// milestone for the whole organization. Timestamps are first-occurrence only
// and never move once set.
export const organizationActivationState = pgTable(
  "organization_activation_state",
  {
    organizationId: text("organization_id")
      .primaryKey()
      .references(() => organization.id, { onDelete: "cascade" }),
    firstMcpAuthorizedAt: timestampColumn("first_mcp_authorized_at"),
    firstMcpToolCallAt: timestampColumn("first_mcp_tool_call_at"),
    // When the owner was invited to review OpenSEO on Trustpilot (hosted).
    trustpilotInvitedAt: timestampColumn("trustpilot_invited_at"),
    updatedAt: timestampColumn("updated_at").notNull().default(isoNow),
  },
);

// Per-project state for the dashboard's onboarding checklist. Most steps
// complete via real product state (audits, teammates, MCP activation). The
// competitor and keyword steps record the first domain overview or keyword
// research run on the project, from the app or an agent; the column names
// predate that. The checklist counts a step done on any of the workspace's
// projects.
export const projectActivationState = pgTable("project_activation_state", {
  projectId: text("project_id")
    .primaryKey()
    .references(() => projects.id, { onDelete: "cascade" }),
  competitorResearchedAt: timestampColumn("competitor_step_clicked_at"),
  keywordResearchedAt: timestampColumn("keyword_step_clicked_at"),
  // "I already connected" on the MCP card: hides the card for this project
  // without faking the org-level first-tool-call milestone, which stays
  // truthful and self-heals when a real external call lands.
  mcpCardDismissedAt: timestampColumn("mcp_card_dismissed_at"),
  // "I use something else" on the dashboard's Analytics card. Hiding the card
  // does not remove the analytics controls from Project Settings. The column
  // keeps its name from when the card offered only GA4.
  analyticsCardDismissedAt: timestampColumn("ga4_card_dismissed_at"),
  updatedAt: timestampColumn("updated_at").notNull().default(isoNow),
});

// Retained backlink profile history. The dashboard no longer writes snapshots.
// Each row keeps its original domain when the project website changes.
export const backlinkSnapshots = pgTable(
  "backlink_snapshots",
  {
    id: serial("id").primaryKey(),
    projectId: text("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    domain: text("domain").notNull(),
    rank: integer("rank"),
    backlinks: bigint("backlinks", { mode: "number" }),
    referringDomains: bigint("referring_domains", { mode: "number" }),
    brokenBacklinks: bigint("broken_backlinks", { mode: "number" }),
    newBacklinks: bigint("new_backlinks", { mode: "number" }),
    lostBacklinks: bigint("lost_backlinks", { mode: "number" }),
    newReferringDomains: bigint("new_referring_domains", { mode: "number" }),
    lostReferringDomains: bigint("lost_referring_domains", { mode: "number" }),
    capturedAt: timestampColumn("captured_at").notNull().default(isoNow),
  },
  (table) => [
    index("backlink_snapshots_project_captured_idx").on(
      table.projectId,
      table.capturedAt,
    ),
  ],
);

// Personal checklist preferences; completion remains derived from product state.
export const dashboardStepDismissals = pgTable(
  "dashboard_step_dismissals",
  {
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    projectId: text("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    step: text("step").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.projectId, table.step] }),
    index("dashboard_step_dismissals_project_idx").on(table.projectId),
  ],
);

// Crawler-access credentials for one host (currently only Shopify's
// domain-scoped crawler signature). Stored on the project (website) it was
// added for; an audit looks across the organization's projects, so a second
// project auditing the same store still picks it up. The signature values are
// encrypted, and never returned to the client.
export const crawlerCredentials = pgTable(
  "crawler_credentials",
  {
    id: text("id").primaryKey(),
    projectId: text("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    // Normalized lowercase hostname, e.g. "www.store.com".
    host: text("host").notNull(),
    provider: text("provider", { enum: ["shopify"] }).notNull(),
    signatureInput: text("signature_input").notNull(),
    signature: text("signature").notNull(),
    // Parsed from the RFC 9421 `expires=` parameter when present; null when
    // the signature input carries no expiry.
    expiresAt: timestampColumn("expires_at"),
    createdByUserId: text("created_by_user_id"),
    createdAt: timestampColumn("created_at").notNull().default(isoNow),
  },
  (table) => [
    uniqueIndex("crawler_credentials_project_host_idx").on(
      table.projectId,
      table.host,
    ),
  ],
);

// Cross-request refresh claims survive Worker instances and prevent duplicate spend.
export { dataRefreshClaims } from "./dashboard.schema";
