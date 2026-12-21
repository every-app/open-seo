import { z } from "zod";

export const dashboardProjectInputSchema = z.object({
  projectId: z.string().min(1),
});

export const dashboardSetupStepSchema = z.enum([
  "competitor",
  "keywords",
  "audit",
  "mcp",
  "skills",
  "team",
  "project",
]);
export type DashboardSetupStep = z.infer<typeof dashboardSetupStepSchema>;
// Steps that complete when the workspace first runs that research, from the
// app or an agent.
export type DashboardResearchStep = Extract<
  DashboardSetupStep,
  "competitor" | "keywords"
>;
export const dashboardStepDismissalSchema = dashboardProjectInputSchema.extend({
  step: dashboardSetupStepSchema,
  dismissed: z.boolean(),
});

export const dashboardSiteTabSchema = z.enum([
  "overview",
  "keywords",
  "backlinks",
  "analytics",
]);
export const ga4DashboardInput = dashboardProjectInputSchema.extend({
  view: z.enum([
    "landing_pages",
    "page_performance",
    "channel_group",
    "source_medium",
    "campaign",
    "event",
    "event_and_landing_page",
    "device",
    "country",
    "new_vs_returning",
    "site_search",
    "item",
  ]),
  days: z.union([z.literal(7), z.literal(28), z.literal(90)]),
  channel: z.enum(["organic_search", "all"]),
  page: z.number().int().min(1).max(40000),
});
export const dashboardSearchSchema = z.object({
  tab: dashboardSiteTabSchema.optional().catch(undefined),
});
export const dashboardBacklinksInputSchema = dashboardProjectInputSchema.extend(
  { kind: z.enum(["new", "lost", "all"]).default("new") },
);
