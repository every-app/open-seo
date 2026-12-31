import { z } from "zod";
import { pageTagsSchema } from "./projectContext";

export const GOAL_INTRO = "How can OpenSEO help me reach my SEO goal?";
export const CHAT_PAGE_SIZE = 20;
export const LOOKUP_CREDITS = 2000;

export enum StarterSkill {
  AiPromptResearch = "ai-prompt-research",
  AiVisibilityAudit = "ai-visibility-audit",
  CompetitiveLandscape = "competitive-landscape",
  CompetitorAnalysis = "competitor-analysis",
  KeywordClustering = "keyword-clustering",
  KeywordResearch = "keyword-research",
  LinkProspecting = "link-prospecting",
  LocalSeo = "local-seo",
  SeoAudit = "seo-audit",
  SeoCoach = "seo-coach",
  ProjectSetup = "seo-project-setup",
  SeoReport = "seo-report",
}

export const skillLabels: Record<StarterSkill, string> = {
  [StarterSkill.AiPromptResearch]: "AI Prompt Research",
  [StarterSkill.AiVisibilityAudit]: "AI Visibility Audit",
  [StarterSkill.CompetitiveLandscape]: "Competitive Landscape",
  [StarterSkill.CompetitorAnalysis]: "Competitor Analysis",
  [StarterSkill.KeywordClustering]: "Keyword Clustering",
  [StarterSkill.KeywordResearch]: "Keyword Research",
  [StarterSkill.LinkProspecting]: "Link Prospecting",
  [StarterSkill.LocalSeo]: "Local SEO",
  [StarterSkill.SeoAudit]: "SEO Audit",
  [StarterSkill.SeoCoach]: "SEO Coach",
  [StarterSkill.ProjectSetup]: "SEO Project Setup",
  [StarterSkill.SeoReport]: "SEO Report",
};

export enum TurnStatus {
  Running = "running",
  Complete = "complete",
  Stopped = "stopped",
  Interrupted = "interrupted",
  Failed = "failed",
}

export const chatScope = z.object({ projectId: z.string().min(1) });

export enum AgentRating {
  Up = "up",
  Down = "down",
}

export const feedbackSchema = chatScope.extend({
  id: z.uuid(),
  rating: z.enum(AgentRating).nullable(),
});

export const chatCursorSchema = z.object({
  updatedAt: z.string().max(40),
  position: z.int().nonnegative(),
  id: z.uuid(),
});
export type ChatCursor = z.infer<typeof chatCursorSchema>;

export function chatCursor({ id, position, updatedAt }: ChatCursor) {
  return { id, position, updatedAt };
}

export const historySchema = chatScope.extend({
  query: z.string().trim().max(180).optional(),
  page: z
    .union([
      z.object({ before: chatCursorSchema }),
      z.object({ after: chatCursorSchema }),
      z.object({ from: chatCursorSchema }),
    ])
    .optional(),
});
export type HistoryOptions = Omit<z.infer<typeof historySchema>, "projectId">;

export const sendSchema = chatScope.extend({
  parentId: z.uuid().nullable(),
  id: z.uuid(),
  text: z.string().trim().min(1).max(12000),
  replyToId: z.uuid().optional(),
  skill: z.enum(StarterSkill).optional(),
});
export type SendInput = z.infer<typeof sendSchema>;
export type ChatReference = Pick<Turn, "id" | "question">;
export type ChatRequest = Pick<SendInput, "text" | "skill"> & {
  replyTo?: ChatReference;
};

/** A source the agent can suggest connecting. */
export enum ProjectConnection {
  SearchConsole = "search_console",
  Analytics = "analytics",
  Website = "website",
}

export const PROJECT_CONNECTION_NAMES: Record<ProjectConnection, string> = {
  [ProjectConnection.SearchConsole]: "Google Search Console",
  [ProjectConnection.Analytics]: "analytics",
  [ProjectConnection.Website]: "your website",
};

export const activitySchema = z.object({
  title: z.string(),
  detail: z.string().optional(),
  /** Exact pages to look up again in this project's saved crawls. */
  pageUrls: z.array(z.string()).optional(),
  /** Keep just the verified public tags, never a page body or tool payload. */
  pageRead: z
    .object({
      url: z.string(),
      includedPageText: z.boolean(),
      tags: pageTagsSchema.partial({ canonical: true }).nullable(),
    })
    .optional(),
  report: z.object({ title: z.string(), savedAt: z.number() }).optional(),
  quote: z.boolean().optional(),
  changesProject: z.boolean().optional(),
  changedGoogleConnection: z.enum(["gsc", "ga4"]).optional(),
  starter: z.enum(StarterSkill).optional(),
  recommendedSkill: z.enum(StarterSkill).optional(),
  loadedSkill: z.enum(StarterSkill).optional(),
  url: z.string().optional(),
  /** A change to the user's website, shown as a card under the reply. */
  websiteChangeId: z.string().optional(),
  suggestedConnection: z.enum(ProjectConnection).optional(),
  failed: z.boolean().optional(),
  startedAt: z.number().optional(),
});
export type Activity = z.infer<typeof activitySchema>;

export function initialActivity(
  starter?: StarterSkill,
  replyTo?: ChatReference,
): Activity[] {
  if (replyTo) return [{ quote: true, title: replyTo.question.slice(0, 180) }];
  return starter
    ? [{ starter, title: `Selected ${starter.replaceAll("-", " ")} skill` }]
    : [];
}

export const turnSchema = chatCursorSchema.extend({
  startedAt: z.string().nullable(),
  rating: feedbackSchema.shape.rating,
  question: z.string(),
  answer: z.string(),
  status: z.enum(TurnStatus),
  activity: z.array(activitySchema),
  error: z.string().nullable(),
});
export type Turn = z.infer<typeof turnSchema>;
