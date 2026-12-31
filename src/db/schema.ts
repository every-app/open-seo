import type { Table } from "drizzle-orm";
import * as d1 from "./d1/schema";
import * as postgres from "./pg/schema";
import { getDatabaseProvider } from "./provider";

// Compare both directions so a missing table, column or incompatible read or
// write type fails compilation. pnpm db:check compares SQL definitions.
type MatchingSchema<S> = {
  [K in keyof S]: S[K] extends Table
    ? Pick<S[K], "$inferSelect" | "$inferInsert">
    : unknown;
};
const schemas = { d1, postgres } satisfies {
  d1: MatchingSchema<typeof postgres>;
  postgres: MatchingSchema<typeof d1>;
};

// Repositories use SQLite's Drizzle types with whichever driver is active.
// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- pnpm db:check checks the driver definitions
const schema = schemas[getDatabaseProvider()] as typeof d1;

export const {
  userOnboardingAnswers,
  userSignupCampaigns,
  accountDeletionRequests,
  weeklyReportSends,
  notifications,
  notificationReads,
  searchNotificationState,
  guestAccounts,
  projects,
  memberProjects,
  invitationProjects,
  savedKeywords,
  savedKeywordTags,
  savedKeywordTagAssignments,
  keywordMetrics,
  rankTrackingConfigs,
  rankTrackingKeywords,
  rankCheckRuns,
  rankSnapshots,
  organizationActivationState,
  projectActivationState,
  dashboardStepDismissals,
  backlinkSnapshots,
  dataRefreshClaims,
  crawlerCredentials,
  projectContextSections,
  projectBrandRules,
  projectCompetitors,
  projectKeyPages,
  projectResearchLog,
  reports,
  reportBranding,
  reportRuns,
  reportTemplates,
  audits,
  auditSchedules,
  auditPages,
  auditIssues,
  auditLighthouseResults,
  retiredChats,
  agentThreads,
  agentTurns,
  websiteChanges,
  websiteConnections,
  user,
  session,
  account,
  apikey,
  verification,
  organization,
  member,
  invitation,
  billingCustomerStatus,
  ga4Connections,
  analyticsKeyConnections,
  gscConnections,
  telemetryState,
  aiTrackers,
  aiPrompts,
  aiRuns,
  aiObservations,
  aiSources,
  aiMatches,
  localRankTrackers,
  localRankChecks,
  localRankKeywords,
  localRankScans,
  localRankPoints,
  localRankBusinesses,
  localRankResults,
  stripeProjectsGrants,
  stripeProjectsResources,
  projectEmbeds,
  everyAppTransfers,
  everyAppTransferUsers,
} = schema;
