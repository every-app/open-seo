import { pick } from "remeda";
import { shareOfVoice } from "@/shared/ai-visibility-results";
import { z } from "zod";
import { EmbedWidget } from "@/shared/embeds";
import { aiBrandLabel } from "@/shared/ai-visibility";
import { aiTrendSchema } from "@/types/schemas/ai-visibility";
import { getSavedKeywordsSchema } from "@/types/schemas/keywords";
import {
  RANK_REPORT_FIELDS,
  getConfigTrendSchema,
  getLatestResultsSchema,
} from "@/types/schemas/rank-tracking";
import {
  searchPerformanceInputSchema,
  searchPerformanceTableInputSchema,
} from "@/types/schemas/search-performance";
import { RankTrackingService } from "@/server/features/rank-tracking/services/RankTrackingService";
import {
  getLatestResults,
  loadRankConfigTrend,
} from "@/server/features/rank-tracking/services/rankTrackingResults";
import {
  loadSearchPerformanceReport,
  loadSearchPerformanceTable,
} from "@/server/features/gsc/services/searchPerformance";
import { getSavedKeywords } from "@/server/features/keywords/services/research/saved-keywords";
import { getTracker } from "@/server/features/ai-visibility/services/aiVisibilityState";
import { loadAiPageResults } from "@/server/features/ai-visibility/services/aiVisibilityResults";
import { loadAiTrend } from "@/server/features/ai-visibility/services/aiVisibilityTrend";

// Only reads used by the page components belong here. Parse with the same
// schemas as the signed-in pages, supplying the project from the link.
function read<S extends z.ZodObject, T>(
  widget: EmbedWidget,
  schema: S,
  load: (data: z.output<S>, domain: string | null) => Promise<T>,
) {
  return {
    widget,
    schema,
    run(
      { projectId, domain }: { projectId: string; domain: string | null },
      input: Record<string, unknown>,
    ) {
      const data = schema.safeParse({ ...input, projectId });
      return data.success ? load(data.data, domain) : null;
    },
  };
}

const project = z.object({ projectId: z.string().min(1) });

async function promptResults({ projectId }: { projectId: string }) {
  const state = await getTracker({ projectId }, { reconcile: false });
  const brand = state.brands.find((b) => b.own);
  const run = state.recentRuns[0];
  const prompts = state.prompts.filter((prompt) => !prompt.archived);
  const ids = new Set(prompts.map((prompt) => prompt.id));
  const loadRun = (runId: string) =>
    loadAiPageResults({
      projectId,
      runId,
      branded: "all",
      competitorGap: false,
      includeHistory: false,
    });
  const results = run ? await loadRun(run.id) : null;
  const metrics = state.previousMetricsRunId
    ? await loadRun(state.previousMetricsRunId)
    : results;
  const visibleRows = (result: typeof results) =>
    result?.rows
      .filter((row) => ids.has(row.promptId))
      .map((row) => ({ ...row, error: null })) ?? [];
  return {
    share: shareOfVoice(metrics?.rows, state),
    brand: brand ? aiBrandLabel(brand) : null,
    topics: state.topics,
    engines: state.engines,
    prompts,
    lastRun: run?.createdAt ?? null,
    collecting: run?.status === "running" || run?.status === "queued",
    rows: visibleRows(results),
    previousMetricRows:
      metrics === results
        ? undefined
        : visibleRows(metrics).filter((row) => !row.excludeFromMetrics),
  };
}

export const embedReads = {
  trackers: read(
    EmbedWidget.Rankings,
    project,
    async ({ projectId }, domain) => {
      const configs = await RankTrackingService.getConfigs(projectId, domain);
      return configs.map((config) =>
        pick(config, [...RANK_REPORT_FIELDS, "scheduledCheckQueued"]),
      );
    },
  ),
  positions: read(
    EmbedWidget.Rankings,
    getLatestResultsSchema,
    async ({ projectId, configId, comparePeriod }) => {
      const result = await getLatestResults(
        configId,
        projectId,
        comparePeriod,
        { activeOnly: true },
      );
      return result.rows;
    },
  ),
  distribution: read(EmbedWidget.Rankings, getConfigTrendSchema, (data) =>
    loadRankConfigTrend(data, { activeOnly: true }),
  ),
  performance: read(
    EmbedWidget.SearchConsole,
    searchPerformanceInputSchema,
    loadSearchPerformanceReport,
  ),
  breakdown: read(
    EmbedWidget.SearchConsole,
    searchPerformanceTableInputSchema,
    loadSearchPerformanceTable,
  ),
  keywords: read(
    EmbedWidget.SavedKeywords,
    getSavedKeywordsSchema,
    getSavedKeywords,
  ),
  prompts: read(EmbedWidget.PromptTracking, project, promptResults),
  visibility: read(EmbedWidget.PromptTracking, aiTrendSchema, loadAiTrend),
};

export type EmbedReads = typeof embedReads;
