import { z } from "zod";
import { withKeywordTimings } from "@/server/lib/searchTiming";
import { buildCacheKey } from "@/server/lib/r2-cache";
import { KEYWORD_CACHE_VERSION } from "@/shared/keyword-research-cache";
import type { KeywordResearchRow } from "@/types/keywords";
import { waitUntil } from "cloudflare:workers";
import { handleServerFunctionError } from "@/server/lib/handleServerFunctionError";
import { createServerFn } from "@tanstack/react-start";
import {
  deleteSavedKeywordTagSchema,
  researchKeywordsSchema,
  saveKeywordsSchema,
  getSavedKeywordsSchema,
  exportSavedKeywordsSchema,
  removeSavedKeywordsSchema,
  refreshSavedKeywordMetricsSchema,
  serpAnalysisSchema,
  updateSavedKeywordTagSchema,
  updateSavedKeywordTagsSchema,
  keywordSuggestionsSchema,
} from "@/types/schemas/keywords";
import { KeywordResearchService } from "@/server/features/keywords/services/KeywordResearchService";
import { KeywordSuggestionService } from "@/server/features/keywords/services/KeywordSuggestionService";
import { recordResearchStep } from "@/server/features/activation/researchActivation";
import {
  requireProjectContext,
  requireProjectRead,
} from "@/serverFunctions/middleware";
import { normalizeKeyword } from "@/shared/keyword-text";
import { resolveMarket } from "@/shared/keyword-locations";

function shouldUseKeywordE2eFixtures() {
  return import.meta.env.VITE_E2E_KEYWORD_FIXTURES === "1";
}

async function getKeywordE2eFixtures() {
  return import("../../tests/fixtures/keyword-research-fixtures");
}

export const researchKeywords = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(
    researchKeywordsSchema.extend({
      progressive: z.boolean().optional(),
      cachedScope: z.string().max(100).optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    const { progressive, cachedScope, ...request } = data;
    const market = resolveMarket(request, context.project);
    const input = {
      ...request,
      ...market,
      projectId: context.projectId,
    };
    async function run(showPreview?: (rows: KeywordResearchRow[]) => void) {
      if (shouldUseKeywordE2eFixtures()) {
        const fixtures = await getKeywordE2eFixtures();
        return fixtures.getKeywordResearchFixture(input, showPreview);
      }
      const result = await KeywordResearchService.research(
        input,
        context,
        undefined,
        showPreview,
      );
      await recordResearchStep(context.projectId, "keywords");
      return result;
    }
    // Open tabs from before streaming still expect the original wire shape.
    if (!progressive) return run();
    // A research result depends on the full request. Rankings can be shared
    // across modes and list sizes, but never across accounts or markets.
    const identity = {
      version: KEYWORD_CACHE_VERSION,
      userId: context.userId,
      organizationId: context.organizationId,
      fixture: shouldUseKeywordE2eFixtures(),
    };
    const [scope, rankingScope] = await Promise.all([
      buildCacheKey("keyword-browser", {
        ...identity,
        input: { ...input, keywords: input.keywords.map(normalizeKeyword) },
      }),
      buildCacheKey("keyword-browser", {
        ...identity,
        projectId: context.projectId,
        ...market,
        locationName: input.locationName,
      }),
    ]);
    const rankingMarket = { ...market, scope: rankingScope };
    if (cachedScope === scope) return { reuse: true as const, rankingMarket };

    let showPreview!: (rows: KeywordResearchRow[]) => void;
    const preview = new Promise<KeywordResearchRow[]>((resolve) => {
      showPreview = resolve;
    });
    const complete = withKeywordTimings(() => run(showPreview));
    // A closed tab must not interrupt provider metering or cache writes.
    waitUntil(Promise.allSettled([complete]).then(() => {}));
    const first = await Promise.race([
      preview.then((rows) => ({ preview: rows })),
      complete.then((result) => ({ result })),
    ]);
    if ("result" in first) return { scope, rankingMarket, ...first };
    // A late rejection is outside the server function's error middleware.
    return {
      scope,
      rankingMarket,
      ...first,
      result: complete.catch(handleServerFunctionError),
    };
  });

export const saveKeywords = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(saveKeywordsSchema)
  .handler(async ({ data, context }) => {
    return KeywordResearchService.saveKeywords({
      ...data,
      ...resolveMarket(data, context.project),
      projectId: context.projectId,
      organizationId: context.organizationId,
    });
  });

export const getSavedKeywords = createServerFn({ method: "POST" })
  .middleware(requireProjectRead)
  .validator(getSavedKeywordsSchema)
  .handler(async ({ data, context }) => {
    return KeywordResearchService.getSavedKeywords({
      ...data,
      projectId: context.projectId,
    });
  });

export const exportSavedKeywords = createServerFn({ method: "POST" })
  .middleware(requireProjectRead)
  .validator(exportSavedKeywordsSchema)
  .handler(async ({ data, context }) => {
    return KeywordResearchService.exportSavedKeywords({
      ...data,
      projectId: context.projectId,
    });
  });

export const updateSavedKeywordTags = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(updateSavedKeywordTagsSchema)
  .handler(async ({ data, context }) => {
    return KeywordResearchService.updateSavedKeywordTags({
      ...data,
      projectId: context.projectId,
    });
  });

export const updateSavedKeywordTag = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(updateSavedKeywordTagSchema)
  .handler(async ({ data, context }) => {
    return KeywordResearchService.updateSavedKeywordTag({
      ...data,
      projectId: context.projectId,
    });
  });

export const deleteSavedKeywordTag = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(deleteSavedKeywordTagSchema)
  .handler(async ({ data, context }) => {
    return KeywordResearchService.deleteSavedKeywordTag({
      ...data,
      projectId: context.projectId,
    });
  });

export const removeSavedKeywords = createServerFn({
  method: "POST",
})
  .middleware(requireProjectContext)
  .validator(removeSavedKeywordsSchema)
  .handler(async ({ data, context }) => {
    return KeywordResearchService.removeSavedKeywords(context.projectId, data);
  });

export const refreshSavedKeywordMetrics = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(refreshSavedKeywordMetricsSchema)
  .handler(async ({ data, context }) => {
    return KeywordResearchService.refreshSavedKeywordMetrics(
      { projectId: context.projectId, savedKeywordIds: data.savedKeywordIds },
      context,
    );
  });

export const getSerpAnalysis = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(serpAnalysisSchema)
  .handler(({ data, context }) =>
    withKeywordTimings(async () => {
      if (shouldUseKeywordE2eFixtures()) {
        const fixtures = await getKeywordE2eFixtures();
        return fixtures.getRankingFixture(data.keyword, data.depth);
      }
      return KeywordResearchService.getSerpAnalysis(
        {
          ...data,
          ...resolveMarket(data, context.project),
          projectId: context.projectId,
        },
        context,
      );
    }),
  );

/** Searches worth running for the project: free, from saved topics and Search Console. */
export const getKeywordSuggestions = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(keywordSuggestionsSchema)
  .handler(({ context }) =>
    KeywordSuggestionService.getSuggestions(context.project),
  );

/** Paid: researches the website once to save topics for a project without any. */
export const generateKeywordSuggestions = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(keywordSuggestionsSchema)
  .handler(({ context }) =>
    KeywordSuggestionService.generate(context.project, context),
  );
