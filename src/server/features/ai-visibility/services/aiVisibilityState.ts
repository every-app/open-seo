import { AiVisibilityRepository as repo } from "../repositories/AiVisibilityRepository";
import { ProjectContextRepository } from "@/server/features/project-context/repositories/ProjectContextRepository";
import {
  aiEngineUsesModelApi,
  AI_ENGINE_LABELS,
  AI_UNSUPPORTED_LOCATIONS,
  type AiEngine,
  type AiTrackerState,
} from "@/shared/ai-visibility";
import { aiEngineSchema } from "@/types/schemas/ai-visibility";
import { latestMetricsRunId } from "../repositories/aiVisibilityTrendRepository";
import { aiPromptIsBranded } from "./aiVisibilityMatching";
import {
  aiBrands,
  aiTopics,
  trackerEngines,
} from "./aiVisibilityConfiguration";
import { aiRunView } from "./aiVisibilityResults";
import { AI_ANSWER_FAILURES } from "./aiVisibilityErrors";
import { reconcileAiRun } from "./aiVisibilityRuns";
import { hasDataforseoAccess } from "@/server/lib/provider-access";

const CONSUMER_NOTE =
  "One consumer-site answer. Collects in any project market country except unsupportedLocationCodes.";
const LIVE_NOTE =
  "One answer from the model's live API with web search, at live API pricing. Collects in any project market country except unsupportedLocationCodes.";
const AI_ENGINE_NOTES: Record<AiEngine, string> = {
  chatgpt: CONSUMER_NOTE,
  gemini: CONSUMER_NOTE,
  google_ai_overview:
    "The AI Overview on one Google results page. A page without an AI Overview is a no-answer result, not a missing brand.",
  google_ai_mode:
    "One answer from Google AI Mode, the AI tab of Google Search. Collects in every project market country.",
  claude: LIVE_NOTE,
  perplexity: LIVE_NOTE,
};

export async function getTracker(
  input: {
    projectId: string;
  },
  { reconcile = true } = {},
): Promise<AiTrackerState> {
  const [config, competitors, recent, providerKey, project, brandPatterns] =
    await Promise.all([
      repo.getConfiguration(input.projectId),
      repo.listCompetitors(input.projectId),
      repo.listRuns(input.projectId, 10),
      hasDataforseoAccess(),
      repo.getProject(input.projectId),
      ProjectContextRepository.listBrandPatterns(input.projectId),
    ]);
  // A run whose workflow stopped is failed here, so it never looks stuck.
  const runs = reconcile
    ? await Promise.all(recent.map((run) => reconcileAiRun(run)))
    : recent;
  const [outcomes, answered] = await Promise.all([
    repo.countOutcomes(runs.map((r) => r.id)),
    config
      ? repo.listAnsweredPromptIds(config.tracker.id)
      : Promise.resolve<string[]>([]),
  ]);
  const answeredIds = new Set(answered);
  const brands = project ? aiBrands(project, competitors, brandPatterns) : [];
  const own = brands.find((b) => b.own);
  const capabilities = aiEngineSchema.options.map((engine) => ({
    engine,
    label: AI_ENGINE_LABELS[engine],
    unsupportedLocationCodes: [...AI_UNSUPPORTED_LOCATIONS[engine]],
    maxPromptLength: 2000,
    note: AI_ENGINE_NOTES[engine],
    modelApi: aiEngineUsesModelApi(engine),
  }));
  const providerConfigured = !!providerKey;
  if (!config)
    return {
      configured: false,
      tracker: null,
      topics: [],
      prompts: [],
      brands,
      engines: [],
      capabilities,
      recentRuns: [],
      providerConfigured,
    };
  const { tracker } = config;
  return {
    configured: true,
    tracker: {
      id: tracker.id,
      projectId: tracker.projectId,
      enabled: tracker.enabled,
      locationCode: tracker.locationCode,
      languageCode: tracker.languageCode,
      scheduleInterval: tracker.scheduleInterval,
      nextCheckAt: tracker.nextCheckAt,
      lastSkipReason:
        tracker.lastSkipReason === AI_ANSWER_FAILURES.runFailed ||
        tracker.lastSkipReason === AI_ANSWER_FAILURES.notCollected
          ? null
          : tracker.lastSkipReason,
      createdAt: tracker.createdAt,
    },
    topics: aiTopics(config),
    prompts: config.prompts.map((p) => ({
      id: p.id,
      text: p.text,
      topic: p.topic,
      excludeFromMetrics: p.excludeFromMetrics,
      paused: p.paused,
      archived: p.archived,
      branded: !!own && aiPromptIsBranded(p.text, own),
      hasResults: answeredIds.has(p.id),
    })),
    brands,
    engines: trackerEngines(tracker),
    capabilities,
    previousMetricsRunId:
      runs.length &&
      !outcomes.some((o) => o.runId === runs[0].id && !o.excludeFromMetrics)
        ? await latestMetricsRunId(input.projectId)
        : undefined,
    recentRuns: runs.map((r) =>
      aiRunView(
        r,
        outcomes.filter((o) => o.runId === r.id),
      ),
    ),
    providerConfigured,
  };
}
