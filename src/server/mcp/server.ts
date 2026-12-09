/* eslint-disable max-lines -- the one tool registry: upstream's tools plus the fork's Bing, Umami, indexing and sitemap tools */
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
import {
  type CallToolResult,
  McpServer,
  type StandardSchemaWithJSON,
  type ToolAnnotations,
} from "@modelcontextprotocol/server";
import { z } from "zod";
import {
  createMcpToolContext,
  MCP_AUTH_CONTEXT_PROP,
  type McpProps,
  type ToolContext,
} from "@/server/mcp/context";
import { objectSchema } from "@/server/mcp/output-schemas";
import { memoizeJsonSchema } from "@/server/mcp/json-schema-memo";
import {
  instrumentMcpToolHandler,
  instrumentMcpToolInput,
} from "@/server/mcp/instrumentation";
import { getBacklinksOverviewTool } from "@/server/mcp/tools/get-backlinks-overview";
import { getBacklinksProfileTool } from "@/server/mcp/tools/get-backlinks-profile";
import { getDomainKeywordSuggestionsTool } from "@/server/mcp/tools/get-domain-keyword-suggestions";
import { getDomainOverviewTool } from "@/server/mcp/tools/get-domain-overview";
import { addRankTrackingKeywordsTool } from "@/server/mcp/tools/add-rank-tracking-keywords";
import { createRankTrackerTool } from "@/server/mcp/tools/create-rank-tracker";
import { estimateRankTrackerCostTool } from "@/server/mcp/tools/estimate-rank-tracker-cost";
import { getRankHistoryTool } from "@/server/mcp/tools/get-rank-history";
import { getRankTrackerTool } from "@/server/mcp/tools/get-rank-tracker";
import { removeRankTrackingKeywordsTool } from "@/server/mcp/tools/remove-rank-tracking-keywords";
import { pinRankTrackingKeywordsTool } from "@/server/mcp/tools/pin-rank-tracking-keywords";
import { runRankTrackerTool } from "@/server/mcp/tools/run-rank-tracker";
import { searchSerpLocationsTool } from "@/server/mcp/tools/search-serp-locations";
import { getSerpResultsTool } from "@/server/mcp/tools/get-serp-results";
import { getAiBrandVisibilityTool } from "@/server/mcp/tools/ai-search-tools";
import {
  getGoogleAnalyticsAudienceBreakdownTool,
  getGoogleAnalyticsEcommercePerformanceTool,
  getGoogleAnalyticsKeyEventsTool,
  getGoogleAnalyticsMeasurementHealthTool,
  getGoogleAnalyticsOrganicLandingPagesTool,
  getGoogleAnalyticsOrganicOverviewTool,
  getGoogleAnalyticsPagePerformanceTool,
  getGoogleAnalyticsSiteSearchTool,
  getGoogleAnalyticsTrafficAcquisitionTool,
  getSearchOpportunitiesTool,
} from "@/server/mcp/tools/google-analytics-tools";
import {
  getUmamiAudienceBreakdownTool,
  getUmamiEventsTool,
  getUmamiOrganicLandingPagesTool,
  getUmamiOverviewTool,
  getUmamiPagePerformanceTool,
  getUmamiRealtimeTool,
  getUmamiTrafficAcquisitionTool,
} from "@/server/mcp/tools/umami-tools";
import {
  getUmamiAttributionTool,
  getUmamiEventPropertiesTool,
  getUmamiFunnelTool,
  getUmamiWebVitalsTool,
} from "@/server/mcp/tools/umami-conversion-tools";
import {
  getUmamiAiReferralsTool,
  getUmamiCampaignsTool,
  getUmamiOrganicBySearchEngineTool,
} from "@/server/mcp/tools/umami-source-tools";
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
import { compareAuditsTool } from "@/server/mcp/tools/audit-compare-tool";
import {
  getSearchConsolePerformanceTool,
  inspectUrlsTool,
} from "@/server/mcp/tools/search-console-tools";
import { getIndexingStatusTool } from "@/server/mcp/tools/indexing-monitor-tools";
import {
  getAuditIssuesTool,
  getAuditLighthouseTool,
  getAuditPagesTool,
  getAuditStatusTool,
  runSiteAuditTool,
} from "@/server/mcp/tools/site-audit-tools";
import { getGuidelineResultsTool } from "@/server/mcp/tools/guideline-tools";
import {
  getAgentReadinessTool,
  runAgentReadinessScanTool,
} from "@/server/mcp/tools/agent-readiness-tools";
import {
  getCoreWebVitalsTool,
  runPagespeedTool,
} from "@/server/mcp/tools/core-web-vitals-tools";
import { getGuidelinesEvaluationBatchTool } from "@/server/mcp/tools/guideline-judge-tools";
import { submitGuidelinesEvaluationTool } from "@/server/mcp/tools/guideline-submit-tool";
import {
  deleteSiteAuditTool,
  listSiteAuditsTool,
} from "@/server/mcp/tools/site-audit-cleanup-tools";
import { checkGoogleIndexingTool } from "@/server/mcp/tools/google-indexing-tools";
import {
  getIndexingCandidatesTool,
  getIndexingLogTool,
  getIndexingSetupTool,
  submitUrlsForIndexingTool,
  verifyIndexNowKeyTool,
} from "@/server/mcp/tools/indexing-tools";
import {
  getSitemapsTool,
  submitSitemapsTool,
  updateSitemapsTool,
} from "@/server/mcp/tools/sitemap-tools";
import { whoamiTool } from "@/server/mcp/tools/whoami";
import { getGoogleSearchUpdatesTool } from "@/server/mcp/tools/google-updates-tool";
import {
  compareSearchEnginesTool,
  getBingAiCitationsTool,
  getBingBacklinksTool,
  getBingCrawlHealthTool,
  getBingKeywordStatsTool,
  getBingOverviewTool,
  getBingSearchPerformanceTool,
  syncBingNowTool,
} from "@/server/mcp/tools/bing-webmaster-tools";
import { explorePromptTool } from "@/server/mcp/tools/explore-prompt";
import { registerWidgetResource } from "@/server/mcp/widget-resource";
import { rememberWidgetResult } from "@/server/mcp/widget-results";
import { MCP_WIDGET_TOOLS } from "@/shared/mcp-contracts";
import {
  showSearchConsolePerformanceTool,
  showSerpResultsTool,
} from "@/server/mcp/tools/widget-tools";

export type ToolSchema = z.ZodType | z.ZodRawShape;

// Tools declare inputSchema as either a raw Zod shape (most tools) or a full
// z.object (the GA4 tools); both normalize to one object schema at
// registration.
export type ToolArgs<Input extends ToolSchema> = Input extends z.ZodType
  ? z.infer<Input>
  : Input extends z.ZodRawShape
    ? z.infer<z.ZodObject<Input>>
    : never;

export type OpenSeoToolDefinition<Input extends ToolSchema> = {
  name: string;
  config: {
    title?: string;
    description?: string;
    inputSchema: Input;
    outputSchema?: ToolSchema;
    annotations?: ToolAnnotations;
    _meta?: Record<string, unknown>;
  };
  handler: (
    args: ToolArgs<Input>,
    context: ToolContext,
  ) => CallToolResult | Promise<CallToolResult>;
};

const widgetToolName = z.enum(MCP_WIDGET_TOOLS);

type ToolSchemas = {
  // Handed to the SDK, which converts them to JSON Schema for tools/list.
  inputSchema: StandardSchemaWithJSON;
  outputSchema: StandardSchemaWithJSON | undefined;
  // The same output schema as zod, for the handler instrumentation.
  outputZod: z.ZodType | undefined;
};

// Built once per isolate and shared by every per-request server (see
// transport.ts) so the SDK's JSON Schema conversion is paid once per tool, not
// once per request. The widget-source tools get a second entry for clients
// without MCP Apps support, which see an output schema without resultId.
const toolSchemaCache = new Map<string, ToolSchemas>();

function toolSchemas(
  tool: {
    name: string;
    config: { inputSchema: ToolSchema; outputSchema?: ToolSchema };
  },
  omitResultId: boolean,
): ToolSchemas {
  const key = omitResultId ? `${tool.name}/no-result-id` : tool.name;
  let schemas = toolSchemaCache.get(key);
  if (!schemas) {
    // Output objects must allow added fields, including nested objects. The
    // tools/list contract test checks every registered tool for cached-client
    // compatibility; input schemas keep their existing validation rules.
    const schema = objectSchema(tool.config.outputSchema);
    const outputZod =
      omitResultId && schema instanceof z.ZodObject
        ? schema.omit({ resultId: true })
        : schema;
    schemas = {
      inputSchema: memoizeJsonSchema(objectSchema(tool.config.inputSchema)),
      outputSchema: outputZod && memoizeJsonSchema(outputZod),
      outputZod,
    };
    toolSchemaCache.set(key, schemas);
  }
  return schemas;
}

function registerOpenSeoTool<Input extends ToolSchema>(
  server: McpServer,
  tool: OpenSeoToolDefinition<Input>,
  authProps: McpProps,
  supportsApps: boolean,
) {
  const widgetSource = widgetToolName.safeParse(tool.name);
  const schemas = toolSchemas(tool, !supportsApps && widgetSource.success);
  const handler = instrumentMcpToolHandler(
    tool.name,
    schemas.outputZod,
    tool.handler,
  );
  server.registerTool(
    tool.name,
    {
      ...tool.config,
      // Wrapped per request, outside the isolate-wide cache: a rejection is
      // reported against this request's caller.
      inputSchema: instrumentMcpToolInput(
        tool.name,
        schemas.inputSchema,
        authProps,
      ),
      outputSchema: schemas.outputSchema,
    },
    async (args, context) => {
      const toolContext = createMcpToolContext(context, authProps);
      const result = await handler(
        // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- args were validated against the tool's own inputSchema just above
        args as ToolArgs<Input>,
        toolContext,
      );
      if (!supportsApps || !widgetSource.success) return result;
      return rememberWidgetResult(
        widgetSource.data,
        args,
        result,
        toolContext.auth,
      );
    },
  );
}

/**
 * Every OpenSEO tool, in order. Each caller registers them its own way: the
 * MCP server here, and the Every App gateway's tool catalog
 * (src/server/everyapp/tools.ts), so a new tool reaches both.
 */
export function registerOpenSeoTools(
  register: <Input extends ToolSchema>(
    tool: OpenSeoToolDefinition<Input>,
  ) => void,
) {
  register(whoamiTool);
  register(listProjectsTool);
  register(createProjectTool);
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
  register(getKeywordMetricsTool);
  register(getAiBrandVisibilityTool);
  register(listSearchConsoleSitesTool);
  register(setSearchConsoleSiteTool);
  register(getSearchConsolePerformanceTool);
  register(inspectUrlsTool);
  register(getIndexingStatusTool);
  register(getGoogleSearchUpdatesTool);
  register(getBingOverviewTool);
  register(getBingSearchPerformanceTool);
  register(getBingCrawlHealthTool);
  register(getBingBacklinksTool);
  register(getBingKeywordStatsTool);
  register(compareSearchEnginesTool);
  register(getBingAiCitationsTool);
  register(syncBingNowTool);
  register(listGoogleAnalyticsPropertiesTool);
  register(setGoogleAnalyticsPropertyTool);
  register(getGoogleAnalyticsOrganicLandingPagesTool);
  register(getGoogleAnalyticsPagePerformanceTool);
  register(getGoogleAnalyticsKeyEventsTool);
  register(getSearchOpportunitiesTool);
  register(getGoogleAnalyticsOrganicOverviewTool);
  register(getGoogleAnalyticsTrafficAcquisitionTool);
  register(getGoogleAnalyticsMeasurementHealthTool);
  register(getGoogleAnalyticsEcommercePerformanceTool);
  register(getGoogleAnalyticsSiteSearchTool);
  register(getGoogleAnalyticsAudienceBreakdownTool);
  register(getUmamiOverviewTool);
  register(getUmamiOrganicLandingPagesTool);
  register(getUmamiPagePerformanceTool);
  register(getUmamiTrafficAcquisitionTool);
  register(getUmamiEventsTool);
  register(getUmamiAudienceBreakdownTool);
  register(getUmamiRealtimeTool);
  register(getUmamiOrganicBySearchEngineTool);
  register(getUmamiAiReferralsTool);
  register(getUmamiCampaignsTool);
  register(getUmamiEventPropertiesTool);
  register(getUmamiFunnelTool);
  register(getUmamiAttributionTool);
  register(getUmamiWebVitalsTool);
  register(runSiteAuditTool);
  register(listSiteAuditsTool);
  register(deleteSiteAuditTool);
  register(getAuditStatusTool);
  register(getAuditIssuesTool);
  register(getAuditPagesTool);
  register(getAuditLighthouseTool);
  register(compareAuditsTool);
  register(getGuidelineResultsTool);
  register(getGuidelinesEvaluationBatchTool);
  register(submitGuidelinesEvaluationTool);
  register(runAgentReadinessScanTool);
  register(getAgentReadinessTool);
  register(getCoreWebVitalsTool);
  register(runPagespeedTool);
  register(getIndexingSetupTool);
  register(verifyIndexNowKeyTool);
  register(checkGoogleIndexingTool);
  register(submitUrlsForIndexingTool);
  register(getIndexingLogTool);
  register(getIndexingCandidatesTool);
  register(getSitemapsTool);
  register(updateSitemapsTool);
  register(submitSitemapsTool);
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

export function createOpenSeoMcpServer(
  authProps: McpProps,
  supportsApps = false,
) {
  const server = new McpServer(
    {
      name: "OpenSEO MCP",
      title: "OpenSEO",
      version: "0.0.12",
      description:
        "SEO research tools for AI agents: keyword research and metrics, SERP and local SERP results, domain and backlink analysis, rank tracking, and Google Search Console performance.",
      websiteUrl: "https://openseo.so",
      icons: [
        {
          src: "https://openseo.so/android-chrome-512x512.png",
          mimeType: "image/png",
          sizes: ["512x512"],
        },
      ],
    },
    {
      // The tool list is fixed per request and no list_changed notification
      // is ever published, so don't advertise the capability — modern clients
      // use it to decide whether to open a subscriptions/listen stream.
      // Without the pre-declaration, registerTool defaults it to true.
      capabilities: { tools: { listChanged: false } },
      // Bounds schema validation work per tools/call (GHSA-46jr-4wx8-v453).
      // The largest real input is a 2,000-keyword list, far under this.
      maxToolInputElements: 20_000,
      // ChatGPT's directory review keeps serving the last approved
      // instructions until a change passes, and this is the approved text.
      // Edit it only alongside a planned review.
      instructions:
        "OpenSEO research tools use credits. Proceed with normal focused research, but ask the user for confirmation before planned batches over 2,000 credits. OpenSEO cannot purchase credits or charge cards. Explain unsupported purchase requests without promoting subscriptions, upgrades or credit purchases, or directing users to checkout." +
        (authProps[MCP_AUTH_CONTEXT_PROP].guestClaimToken
          ? " This connection uses a guest OpenSEO account: the user connected without signing up. It has the same free credits as a new account. Adding credits, connecting Google Search Console or Google Analytics, and using the OpenSEO web app need a full account; whoami gives the link that creates one; signing up in the browser that connected OpenSEO keeps the user's projects and this connection."
          : ""),
    },
  );

  const register = <Input extends ToolSchema>(
    tool: OpenSeoToolDefinition<Input>,
  ) => registerOpenSeoTool(server, tool, authProps, supportsApps);

  if (supportsApps) {
    registerWidgetResource(server);
    register(showSerpResultsTool);
    register(showSearchConsolePerformanceTool);
  }

  registerOpenSeoTools(register);

  return server;
}
