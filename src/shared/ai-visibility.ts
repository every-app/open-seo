import {
  getIsoCountryCode,
  LOCATION_OPTIONS,
  SERP_LANGUAGE_OPTIONS,
} from "@/shared/keyword-locations";
import { supportsWebSearchCountry } from "@/shared/prompt-search-countries";

export type AiEngine =
  | "chatgpt"
  | "gemini"
  | "google_ai_overview"
  | "google_ai_mode"
  | "claude"
  | "perplexity";
export const AI_ENGINE_LABELS: Record<AiEngine, string> = {
  chatgpt: "ChatGPT",
  gemini: "Gemini",
  google_ai_overview: "Google AI Overviews",
  google_ai_mode: "Google AI Mode",
  claude: "Claude",
  perplexity: "Perplexity",
};
/**
 * Engines DataForSEO has no LLM Scraper for. Their answers come from the live
 * LLM Responses API, at live API pricing. Each name is also its API model slug.
 */
export type AiModelApiEngine = Extract<AiEngine, "claude" | "perplexity">;
export function aiEngineUsesModelApi(
  engine: AiEngine,
): engine is AiModelApiEngine {
  return engine === "claude" || engine === "perplexity";
}
/**
 * Raw DataForSEO USD for one answer, standard queue. AI Overviews is one
 * organic SERP page ($0.0006) plus the async overview load ($0.0006). AI Mode
 * is one AI Mode SERP task.
 */
export const AI_RECORD_COST_USD = 0.0012;
/**
 * Raw DataForSEO USD for one live answer, used by manual runs. AI Overviews is
 * one live organic SERP page ($0.002) plus the async overview load ($0.002).
 * AI Mode is one live AI Mode SERP task.
 */
export const AI_LIVE_RECORD_COST_USD = 0.004;
export type AiScheduleInterval = "daily" | "weekly" | "monthly";
export type AiObservationStatus = "pending" | "completed" | "failed";
/** Prompts without a chosen topic are grouped here. */
export const AI_DEFAULT_TOPIC = "General";
/** Unarchived prompts one project can track. */
export const AI_PROMPT_LIMIT = 1000;
/** The limit with Claude or Perplexity on, whose answers cost far more. */
export const AI_MODEL_API_PROMPT_LIMIT = 300;

export function aiPromptLimit(engines: readonly AiEngine[]) {
  return engines.some(aiEngineUsesModelApi)
    ? AI_MODEL_API_PROMPT_LIMIT
    : AI_PROMPT_LIMIT;
}
/**
 * Live answers per workflow step. A Worker holds 6 connections open at once,
 * so a larger step only queues calls behind the first 6.
 */
export const AI_LIVE_ANSWERS_PER_STEP = 6;
export const AI_SEARCH_ATTEMPTS = 3;
/** A hosted live step usually takes 20-30 seconds (Nov 2026). */
const AI_LIVE_STEP_SECONDS = 25;

/** How long a Run now check takes, in words. Its steps run one at a time. */
export function aiLiveRunDuration(answers: number) {
  const minutes =
    (Math.ceil(answers / AI_LIVE_ANSWERS_PER_STEP) * AI_LIVE_STEP_SECONDS) / 60;
  if (minutes <= 5) return "a few minutes";
  if (minutes < 90) return `about ${Math.ceil(minutes / 10) * 10} minutes`;
  return `about ${Math.round(minutes / 60)} hours`;
}

/**
 * A first check with more answers than this collects like a scheduled one,
 * through the cheaper standard queue. In December 2026, live checks of 101-200
 * answers took 37 minutes at the median and 68 at the 90th percentile; queued
 * ones took 13 and 32. The gap widens with size.
 */
const AI_LIVE_BASELINE_ANSWERS = 100;

/** Whether a run collects through the standard queue instead of live. */
export function aiRunIsQueued(trigger: AiRun["trigger"], answers: number) {
  return (
    trigger === "scheduled" ||
    (trigger === "baseline" && answers > AI_LIVE_BASELINE_ANSWERS)
  );
}

/** Answers the normal 30-minute collection window has time for. */
const AI_QUEUED_WINDOW_ANSWERS = 600;
/** The slowest pace a larger queued run is given time for. */
const AI_QUEUED_ANSWERS_PER_MINUTE = 20;

/** Extra collection time for a large queued run. */
export function aiQueuedExtraMinutes(answers: number) {
  return Math.ceil(
    Math.max(0, answers - AI_QUEUED_WINDOW_ANSWERS) /
      AI_QUEUED_ANSWERS_PER_MINUTE,
  );
}

/**
 * How long a first check takes, in words. Nine in ten finished within this in
 * December 2026, live or queued. No run then had over 1,200 answers, so above
 * that it is the time a run is allowed.
 */
export function aiFirstCheckDuration(answers: number) {
  if (answers <= 60) return "a few minutes";
  if (answers <= AI_QUEUED_WINDOW_ANSWERS) return "up to 40 minutes";
  if (answers <= 1200) return "about an hour";
  return `up to ${Math.ceil(1 + aiQueuedExtraMinutes(answers) / 60)} hours`;
}
export interface AiPrompt {
  id: string;
  text: string;
  topic: string;
  excludeFromMetrics: boolean;
  paused: boolean;
  archived: boolean;
  branded: boolean;
  /** Whether any run has collected answer text for this prompt. */
  hasResults: boolean;
}
export interface AiBrand {
  name: string;
  domain: string;
  own: boolean;
}
/** The auto-created project's name. It is never matched as the project's brand. */
export function isDefaultProjectName(name: string) {
  return name.trim().toLowerCase() === "default";
}
/** The name AI visibility looks for in answers. */
export function ownBrandName(project: {
  name: string;
  brandName: string | null;
}) {
  return project.brandName || project.name;
}
/**
 * What a brand goes by, on screen and when matching answers. "Default" names the
 * auto-created project, not a business, so that project goes by its website. A
 * competitor can really be called that, so it keeps its name.
 */
export function aiBrandLabel(brand: Pick<AiBrand, "name" | "domain" | "own">) {
  return brand.own && isDefaultProjectName(brand.name)
    ? brand.domain
    : brand.name;
}
export interface AiTracker {
  id: string;
  projectId: string;
  enabled: boolean;
  locationCode: number;
  languageCode: string;
  scheduleInterval: AiScheduleInterval;
  nextCheckAt: string | null;
  lastSkipReason: string | null;
  createdAt: string;
}
export interface AiCapability {
  engine: AiEngine;
  label: string;
  /** Countries from the shared market list this engine cannot collect in. */
  unsupportedLocationCodes: number[];
  maxPromptLength: number;
  note: string;
  /** Every run asks the model's API, at live API pricing. */
  modelApi: boolean;
}
export interface AiRun {
  id: string;
  failureNotice: { title: string; detail: string } | null;
  status: "queued" | "running" | "completed" | "partial" | "failed";
  trigger: "baseline" | "scheduled" | "manual";
  expected: number;
  completed: number;
  failed: number;
  pending: number;
  createdAt: string;
  completedAt: string | null;
  pollAfterSeconds: number;
}
export interface AiTrackerState {
  configured: boolean;
  tracker: AiTracker | null;
  /** Topics of unarchived prompts, in name order. */
  topics: string[];
  prompts: AiPrompt[];
  brands: AiBrand[];
  engines: AiEngine[];
  capabilities: AiCapability[];
  /** Only set when the newest check contains exclusively excluded prompts. */
  previousMetricsRunId?: string;
  recentRuns: AiRun[];
  providerConfigured: boolean;
}
export interface AiResearchedPrompt {
  text: string;
  /** Near-duplicate prompts merged into this one. */
  variants: string[];
  sources: {
    domain: string;
    url: string;
    title: string | null;
    own: boolean;
  }[];
  ownDomainCited: boolean;
  brandMentioned: boolean;
  tracked: boolean;
}
export enum PromptResearchStage {
  Researching = "researching",
  Collecting = "collecting",
  Reviewing = "reviewing",
}
export interface AiPromptResearchResult {
  running: boolean;
  stage?: PromptResearchStage;
  remainingMs?: number;
  partial: boolean;
  keyword: string;
  /** Most relevant questions first. */
  prompts: AiResearchedPrompt[];
}
/** Preserve fractional cents on provider and OpenSEO quotes. */
export function aiMoney(value: number) {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 6,
  }).format(value);
}

export interface AiCostEstimate {
  promptCount: number;
  engineCount: number;
  observations: number;
  providerCostUsd: number;
  costUsd: number;
  costCredits: number;
  /** A one-off Run now check collects live answers, at the live price. */
  runNowCostUsd: number;
  runNowCostCredits: number;
  /**
   * First check triggered immediately by enabling this tracker's first
   * schedule, at the live or scheduled price (aiRunIsQueued).
   */
  baselineCostUsd: number | null;
  scheduleInterval: AiScheduleInterval;
  checksPerMonth: number;
  monthlyCostUsd: number;
  currency: "USD";
  warnings: string[];
}
export interface AiBrandResult {
  name: string;
  domain: string;
  own: boolean;
  mentioned: boolean;
  cited: boolean;
  /** Character offset of the first mention in the answer, or null. */
  firstMention: number | null;
}
export interface AiObservationRow {
  id: string;
  runId: string;
  promptId: string;
  prompt: string;
  topic: string;
  branded: boolean;
  excludeFromMetrics: boolean;
  engine: AiEngine;
  status: AiObservationStatus;
  answerStatus: "answered" | "no_answer" | null;
  brands: AiBrandResult[];
  citationCount: number;
  collectedAt: string | null;
  error: string | null;
}
export interface AiBrandSummary {
  name: string;
  domain: string;
  own: boolean;
  /** Answered collections in scope; the denominator for both rates. */
  answers: number;
  mentions: number;
  citations: number;
  /** Sum and count of mention positions (1 = named first) in answers naming it. */
  positionTotal: number;
  positionCount: number;
}
export interface AiResults {
  runId: string | null;
  run: AiRun | null;
  rows: AiObservationRow[];
  totalCount: number;
  nextCursor: string | null;
  summaries: AiBrandSummary[];
  coverage: {
    expected: number;
    completed: number;
    noAnswer: number;
    failed: number;
    pending: number;
  };
  appliedFilters: {
    topic?: string;
    engines?: AiEngine[];
    competitorGap: boolean;
    branded: string;
  };
  truncated: boolean;
}
export interface AiSource {
  url: string;
  domain: string;
  title: string | null;
  position: number;
}
export interface AiAnswer {
  observation: AiObservationRow;
  answerText: string | null;
  answerMarkdown: string | null;
  /** Cited pages, in the engine's order. */
  sources: AiSource[];
  /** Where each mentioned brand appears in answerText. */
  mentions: { domain: string; spans: { start: number; end: number }[] }[];
  requestedLocationCode: number;
  requestedLanguageCode: string;
  truncated: boolean;
}
export interface AiSourceRow {
  key: string;
  url: string | null;
  domain: string;
  title: string | null;
  ownership: "own" | "competitor" | "other";
  answerCount: number;
  promptCount: number;
  /** The tracked prompts whose answers cited this source. */
  promptIds: string[];
  engines: { engine: AiEngine; answerCount: number }[];
  observationIds: string[];
  truncated: boolean;
}
export interface AiSources {
  runId: string | null;
  rows: AiSourceRow[];
  totalCount: number;
  nextCursor: string | null;
  coverage: AiResults["coverage"];
  appliedFilters: AiResults["appliedFilters"] & {
    ownership: "all" | "own" | "competitor" | "other";
  };
  groupBy: "url" | "domain";
  truncated: boolean;
}

export interface AiTrendCoverage {
  runs: number;
  expected: number;
  answered: number;
  noAnswer: number;
  failed: number;
}
export interface AiTrendPeriod {
  start: string;
  end: string;
  coverage: AiTrendCoverage;
}
/**
 * One metric over prompt/engine/market/brand-identity cells. Each rate is the mean of the
 * cells' own rates, so every cell counts equally in both periods.
 */
export interface AiTrendMetric {
  /** Mean over matched cells, or over every current cell without a comparison. */
  current: number | null;
  previous: number | null;
  /** Percentage points, only when the comparison is fair. */
  change: number | null;
  matchedCells: number;
  currentCells: number;
  previousCells: number;
}
export type AiTrendComparison =
  | "comparable"
  | "incomplete"
  | "scope_changed"
  | "no_previous"
  | "no_data";
export interface AiTrend {
  days: 7 | 28 | 90;
  comparison: AiTrendComparison;
  current: AiTrendPeriod;
  previous: AiTrendPeriod;
  mentions: AiTrendMetric;
  citations: AiTrendMetric;
  engines: {
    engine: AiEngine;
    mentions: AiTrendMetric;
    citations: AiTrendMetric;
  }[];
  /** One point per finished run, oldest first. */
  runs: {
    runId: string;
    createdAt: string;
    mentionRate: number | null;
    citationRate: number | null;
    coverage: AiTrendCoverage;
  }[];
}

/**
 * Countries from the shared market list that DataForSEO cannot collect for an
 * engine. Keep in sync with each engine's DataForSEO locations endpoint.
 */
export const AI_UNSUPPORTED_LOCATIONS: Record<AiEngine, readonly number[]> = {
  chatgpt: [
    2016, 2162, 2166, 2184, 2275, 2316, 2344, 2446, 2531, 2534, 2535, 2570,
    2574, 2580, 2612, 2772, 2831, 2832, 2833, 2862,
  ],
  gemini: [],
  google_ai_overview: [],
  // AI Mode has no locations endpoint of its own. Every country and language
  // in the shared market list had returned an answer by 2026-11-13.
  google_ai_mode: [],
  claude: liveUnsupportedLocations("claude"),
  perplexity: liveUnsupportedLocations("perplexity"),
};

/** Countries a live engine's web search does not accept. */
function liveUnsupportedLocations(engine: AiModelApiEngine): number[] {
  return LOCATION_OPTIONS.filter(
    (option) =>
      !supportsWebSearchCountry(
        engine,
        getIsoCountryCode(option.code).toUpperCase(),
      ),
  ).map((option) => option.code);
}

/** "In progress" while a collection is unfinished. */
export function aiObservationStatusLabel(status: AiObservationStatus): string {
  return status === "pending" ? "In progress" : status;
}

/** An empty AI Overviews result means Google showed no overview. */
export function aiNoAnswerLabel(engine: AiEngine): string {
  return engine === "google_ai_overview"
    ? "No AI Overview shown"
    : "No substantive answer";
}

/** The selected engines that cannot collect in this country. */
export function aiEnginesWithoutLocation(
  engines: readonly AiEngine[],
  locationCode: number,
): AiEngine[] {
  return engines.filter((engine) =>
    AI_UNSUPPORTED_LOCATIONS[engine].includes(locationCode),
  );
}

export function aiCountryLabel(locationCode: number): string {
  return (
    LOCATION_OPTIONS.find((option) => option.code === locationCode)?.label ??
    `Location ${locationCode}`
  );
}

/** "Bulgaria · Bulgarian" */
export function aiMarketLabel(market: {
  locationCode: number;
  languageCode: string;
}): string {
  const language =
    SERP_LANGUAGE_OPTIONS.find((option) => option.code === market.languageCode)
      ?.label ?? market.languageCode;
  return `${aiCountryLabel(market.locationCode)} · ${language}`;
}
