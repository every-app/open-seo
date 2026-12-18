import type {
  CallToolResult,
  ToolAnnotations,
} from "@modelcontextprotocol/server";
import type { z } from "zod";
import type { ToolContext } from "@/server/mcp/context";
import type { ProjectAuthorized } from "@/server/mcp/project-auth";
import {
  getAiVisibilityTrackerTool,
  generateAiVisibilityPromptsTool,
  researchAiVisibilityPromptsTool,
  completeAiResearchSetupTool,
  saveAiVisibilityTrackerTool,
  estimateAiVisibilityCostTool,
  setAiVisibilityScheduleTool,
  runAiVisibilityCheckTool,
  getAiVisibilityRunTool,
  getAiVisibilityResultsTool,
  getAiVisibilityAnswerTool,
  getAiVisibilitySourcesTool,
  getAiVisibilityTrendTool,
  exportAiVisibilityDataTool,
} from "@/server/mcp/tools/ai-visibility-tools";
import { submitIndexNowUrlsTool } from "@/server/mcp/tools/submit-indexnow-urls";
import { getBacklinksOverviewTool } from "@/server/mcp/tools/get-backlinks-overview";
import { getBacklinksProfileTool } from "@/server/mcp/tools/get-backlinks-profile";
import { getDomainKeywordSuggestionsTool } from "@/server/mcp/tools/get-domain-keyword-suggestions";
import { getDomainOverviewTool } from "@/server/mcp/tools/get-domain-overview";
import { addRankTrackingKeywordsTool } from "@/server/mcp/tools/add-rank-tracking-keywords";
import { archiveRankTrackerTool } from "@/server/mcp/tools/archive-rank-tracker";
import { createRankTrackerTool } from "@/server/mcp/tools/create-rank-tracker";
import { estimateRankTrackerCostTool } from "@/server/mcp/tools/estimate-rank-tracker-cost";
import { getRankHistoryTool } from "@/server/mcp/tools/get-rank-history";
import { getRankTrackerTool } from "@/server/mcp/tools/get-rank-tracker";
import { removeRankTrackingKeywordsTool } from "@/server/mcp/tools/remove-rank-tracking-keywords";
import { pinRankTrackingKeywordsTool } from "@/server/mcp/tools/pin-rank-tracking-keywords";
import { runRankTrackerTool } from "@/server/mcp/tools/run-rank-tracker";
import { setRankTrackerScheduleTool } from "@/server/mcp/tools/set-rank-tracker-schedule";
import { searchSerpLocationsTool } from "@/server/mcp/tools/search-serp-locations";
import { getSerpResultsTool } from "@/server/mcp/tools/get-serp-results";
import { searchGoogleJobsTool } from "@/server/mcp/tools/search-google-jobs";
import {
  crawlWebsiteTool,
  mapWebsiteTool,
  searchWebTool,
} from "@/server/mcp/tools/web-research-tools";
import { scrapePageTool } from "@/server/mcp/tools/scrape-page-tool";
import {
  getBrandProfileTool,
  searchNewsTool,
} from "@/server/mcp/tools/company-research-tools";
import {
  enrichPersonTool,
  searchPeopleTool,
} from "@/server/mcp/tools/people-research-tools";
import {
  getWebsiteStyleguideTool,
  researchWebTool,
  searchCompaniesTool,
} from "@/server/mcp/tools/web-insights-tools";
import {
  getGoogleAnalyticsAudienceBreakdownTool,
  getGoogleAnalyticsEcommercePerformanceTool,
  getAnalyticsConversionsTool,
  getGoogleAnalyticsMeasurementHealthTool,
  getAnalyticsOrganicLandingPagesTool,
  getAnalyticsOrganicOverviewTool,
  getGoogleAnalyticsPagePerformanceTool,
  getGoogleAnalyticsSiteSearchTool,
  getAnalyticsTrafficAcquisitionTool,
  getSearchOpportunitiesTool,
  underOldName,
} from "@/server/mcp/tools/analytics-tools";
import { archiveProjectTool } from "@/server/mcp/tools/archive-project";
import { createProjectTool } from "@/server/mcp/tools/create-project";
import {
  listGoogleAnalyticsPropertiesTool,
  listSearchConsoleSitesTool,
  setGoogleAnalyticsPropertyTool,
  setSearchConsoleSiteTool,
} from "@/server/mcp/tools/google-connection-tools";
import { listProjectsTool } from "@/server/mcp/tools/list-projects";
import {
  researchProjectWebsiteTool,
  saveProjectWebsiteSetupTool,
} from "@/server/mcp/tools/project-website";
import {
  getProjectContextTool,
  updateProjectContextTool,
} from "@/server/mcp/tools/project-context";
import { listSavedKeywordsTool } from "@/server/mcp/tools/list-saved-keywords";
import { removeSavedKeywordsTool } from "@/server/mcp/tools/remove-saved-keywords";
import { updateAiResearchKeywordsTool } from "@/server/mcp/tools/update-ai-research-keywords";
import {
  findSerpCompetitorsTool,
  getGoogleBusinessQuestionsTool,
  getKeywordMetricsTool,
  getLocalSerpResultsTool,
  getRankedKeywordsTool,
  searchLocalBusinessesTool,
} from "@/server/mcp/tools/dataforseo-research-tools";
import {
  getBusinessProfileTool,
  getBusinessReviewsTool,
  getBusinessUpdatesTool,
  getLocalRankGridTool,
  listBusinessCategoriesTool,
} from "@/server/mcp/tools/local-seo-tools";
import { getLocalRankTrackerTool } from "@/server/mcp/tools/get-local-rank-tracker";
import {
  deleteReportTool,
  getReportTool,
  listReportsTool,
  saveReportTool,
} from "@/server/mcp/tools/report-tools";
import { getReportFormatTool } from "@/server/mcp/tools/get-report-format";
import { setReportSharingTool } from "@/server/mcp/tools/report-sharing-tools";
import {
  deleteReportTemplateTool,
  listReportTemplatesTool,
  saveReportTemplateTool,
} from "@/server/mcp/tools/report-template-tools";
import { getSuggestedKeywordsTool } from "@/server/mcp/tools/get-suggested-keywords";
import { researchKeywordsTool } from "@/server/mcp/tools/research-keywords";
import { saveKeywordsTool } from "@/server/mcp/tools/save-keywords";
import {
  getSearchConsolePerformanceTool,
  inspectUrlsTool,
} from "@/server/mcp/tools/search-console-tools";
import {
  getAuditIssuesTool,
  getAuditLighthouseTool,
  getAuditPagesTool,
  getAuditStatusTool,
  runSiteAuditTool,
} from "@/server/mcp/tools/site-audit-tools";
import {
  deleteSiteAuditTool,
  listSiteAuditsTool,
} from "@/server/mcp/tools/site-audit-cleanup-tools";
import { whoamiTool } from "@/server/mcp/tools/whoami";
import { explorePromptTool } from "@/server/mcp/tools/explore-prompt";

export type ToolSchema = z.ZodObject | z.ZodRawShape;

// Tools declare inputSchema as either a raw Zod shape (most tools) or a full
// z.object (the GA4 tools); both normalize to one object schema at
// registration.
export type ToolArgs<Input extends ToolSchema> = Input extends z.ZodType
  ? z.infer<Input>
  : Input extends z.ZodRawShape
    ? z.infer<z.ZodObject<Input>>
    : never;

// Each registration checks the handler's return type against its own schema.
// The SDK still validates runtime values and refinements.
type ToolResult<Output extends ToolSchema> = CallToolResult & {
  structuredContent: ToolArgs<Output>;
};

type ToolHandler<Args, Result> = ((
  args: Args,
  context: ToolContext,
) => Result | Promise<Result>) &
  (Required<Args> extends { projectId: unknown } ? ProjectAuthorized : unknown);

export type OpenSeoToolDefinition<
  Input extends ToolSchema,
  Output extends ToolSchema,
> = {
  name: string;
  config: {
    title?: string;
    description: string;
    inputSchema: Input;
    outputSchema: Output;
    annotations?: ToolAnnotations;
    _meta?: Record<string, unknown>;
  };
  handler: ToolHandler<ToolArgs<Input>, ToolResult<Output>>;
};

// MCP and Every App register the same tools in the same order.
export function registerOpenSeoTools(
  register: <Input extends ToolSchema, Output extends ToolSchema>(
    tool: OpenSeoToolDefinition<Input, Output>,
  ) => void,
  { aliases = true } = {},
) {
  register(whoamiTool);
  register(listProjectsTool);
  register(createProjectTool);
  register(archiveProjectTool);
  register(researchProjectWebsiteTool);
  register(saveProjectWebsiteSetupTool);
  register(getProjectContextTool);
  register(updateProjectContextTool);
  register(listSavedKeywordsTool);
  register(removeSavedKeywordsTool);
  register(getSuggestedKeywordsTool);
  register(researchKeywordsTool);
  register(saveKeywordsTool);
  register(getDomainOverviewTool);
  register(getDomainKeywordSuggestionsTool);
  register(getBacklinksOverviewTool);
  register(getBacklinksProfileTool);
  register(getSerpResultsTool);
  register(searchSerpLocationsTool);
  register(searchGoogleJobsTool);
  register(searchWebTool);
  register(scrapePageTool);
  register(mapWebsiteTool);
  register(crawlWebsiteTool);
  register(researchWebTool);
  register(searchNewsTool);
  register(getBrandProfileTool);
  register(getWebsiteStyleguideTool);
  register(searchCompaniesTool);
  register(searchPeopleTool);
  register(enrichPersonTool);
  register(getAiVisibilityTrackerTool);
  register(explorePromptTool);
  register(generateAiVisibilityPromptsTool);
  register(researchAiVisibilityPromptsTool);
  register(completeAiResearchSetupTool);
  register(updateAiResearchKeywordsTool);
  register(saveAiVisibilityTrackerTool);
  register(estimateAiVisibilityCostTool);
  register(setAiVisibilityScheduleTool);
  register(runAiVisibilityCheckTool);
  register(getAiVisibilityRunTool);
  register(getAiVisibilityResultsTool);
  register(getAiVisibilityAnswerTool);
  register(getAiVisibilitySourcesTool);
  register(getAiVisibilityTrendTool);
  register(exportAiVisibilityDataTool);
  register(createRankTrackerTool);
  register(getRankTrackerTool);
  register(getRankHistoryTool);
  register(addRankTrackingKeywordsTool);
  register(removeRankTrackingKeywordsTool);
  register(pinRankTrackingKeywordsTool);
  register(estimateRankTrackerCostTool);
  register(runRankTrackerTool);
  register(setRankTrackerScheduleTool);
  register(archiveRankTrackerTool);
  register(getRankedKeywordsTool);
  register(findSerpCompetitorsTool);
  register(searchLocalBusinessesTool);
  register(getLocalSerpResultsTool);
  register(getGoogleBusinessQuestionsTool);
  register(getBusinessProfileTool);
  register(getBusinessReviewsTool);
  register(getBusinessUpdatesTool);
  register(listBusinessCategoriesTool);
  register(getLocalRankGridTool);
  register(getLocalRankTrackerTool);
  register(getKeywordMetricsTool);
  register(listSearchConsoleSitesTool);
  register(setSearchConsoleSiteTool);
  register(getSearchConsolePerformanceTool);
  register(inspectUrlsTool);
  register(submitIndexNowUrlsTool);
  register(listGoogleAnalyticsPropertiesTool);
  register(setGoogleAnalyticsPropertyTool);
  register(getAnalyticsOrganicLandingPagesTool);
  register(getGoogleAnalyticsPagePerformanceTool);
  register(getAnalyticsConversionsTool);
  register(getSearchOpportunitiesTool);
  register(getAnalyticsOrganicOverviewTool);
  register(getAnalyticsTrafficAcquisitionTool);
  if (aliases) {
    // The names these four had before PostHog joined Google Analytics.
    register(
      underOldName(
        getAnalyticsOrganicOverviewTool,
        "get_google_analytics_organic_overview",
      ),
    );
    register(
      underOldName(
        getAnalyticsOrganicLandingPagesTool,
        "get_google_analytics_organic_landing_pages",
      ),
    );
    register(
      underOldName(
        getAnalyticsTrafficAcquisitionTool,
        "get_google_analytics_traffic_acquisition",
      ),
    );
    register(
      underOldName(
        getAnalyticsConversionsTool,
        "get_google_analytics_key_events",
      ),
    );
  }
  register(getGoogleAnalyticsMeasurementHealthTool);
  register(getGoogleAnalyticsEcommercePerformanceTool);
  register(getGoogleAnalyticsSiteSearchTool);
  register(getGoogleAnalyticsAudienceBreakdownTool);
  register(runSiteAuditTool);
  register(listSiteAuditsTool);
  register(deleteSiteAuditTool);
  register(getAuditStatusTool);
  register(getAuditIssuesTool);
  register(getAuditPagesTool);
  register(getAuditLighthouseTool);
  register(getReportFormatTool);
  register(saveReportTool);
  register(listReportsTool);
  register(getReportTool);
  register(setReportSharingTool);
  register(deleteReportTool);
  register(listReportTemplatesTool);
  register(saveReportTemplateTool);
  register(deleteReportTemplateTool);
}
