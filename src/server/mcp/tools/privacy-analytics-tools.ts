import { z } from "zod";
import { requireOrgPermission } from "@/server/auth/org-gate";
import { PrivacyAnalyticsService } from "@/server/features/privacy-analytics/services/PrivacyAnalyticsService";
import { buildProjectMeta } from "@/server/mcp/context";
import { mcpResponse } from "@/server/mcp/formatters";
import {
  looseObjectOutputSchema,
  optionalMetaOutputSchema,
} from "@/server/mcp/output-schemas";
import { withMcpProjectAuth } from "@/server/mcp/project-auth";
import { projectIdSchema } from "@/server/mcp/schemas";
import { formatMcpTable } from "@/server/mcp/table";

const dateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .describe("Inclusive YYYY-MM-DD date. Provide both startDate and endDate.");

const annotations = {
  readOnlyHint: true,
  openWorldHint: true,
  destructiveHint: false,
};

const overviewInputSchema = z.strictObject({
  projectId: projectIdSchema,
  startDate: dateSchema.optional(),
  endDate: dateSchema.optional(),
});
type OverviewArgs = z.infer<typeof overviewInputSchema>;

export const getPrivacyAnalyticsOrganicOverviewTool = {
  name: "get_privacy_analytics_organic_overview",
  config: {
    title: "Get Umami or Plausible organic overview",
    description:
      "Check whether search traffic is improving on a site tracked with Umami or Plausible: visitors, visits, pageviews, bounce rate, and average visit duration from search engines (Google, Bing, DuckDuckGo, Yahoo, Ecosia, Yandex, Baidu, Brave and others), compared with an equal-length previous period, with a per-engine breakdown. AI assistants (ChatGPT, Perplexity, Gemini, Copilot) are listed separately and are not in the totals. Umami reports visitors and visits only: its referrer filter works per event, so pageviews, bounce rate, and duration come back null for Umami. Defaults to the last 28 complete UTC days. Reads only the project's connected Umami or Plausible site, which is set up on the project's Integrations page. Uses no credits. For the pages behind the totals, use get_privacy_analytics_organic_landing_pages. For a Google Analytics property, use get_google_analytics_organic_overview.",
    inputSchema: overviewInputSchema,
    outputSchema: looseObjectOutputSchema,
    annotations,
  },
  handler: withMcpProjectAuth(async (args: OverviewArgs, context) => {
    const result = await PrivacyAnalyticsService.getOrganicOverview(args);
    const totals = formatMcpTable(
      [
        "visitors",
        "visits",
        "pageviews",
        "bounceRate",
        "avgVisitDurationSeconds",
      ] as const,
      [
        { header: "metric", value: (metric) => metric },
        {
          header: "current",
          value: (metric) => result.current[metric],
        },
        {
          header: "previous",
          value: (metric) => result.previous?.[metric] ?? null,
        },
      ],
    );
    const sources = (title: string, rows: typeof result.searchEngines) =>
      rows.length === 0
        ? `\n\n${title}: none in this range.`
        : `\n\n${title}\n${formatMcpTable(rows, [
            { header: "source", value: (row) => row.source },
            { header: "visitors", value: (row) => row.visitors },
            { header: "visits", value: (row) => row.visits },
            { header: "pageviews", value: (row) => row.pageviews },
          ])}`;
    const { startDate, endDate } = result.request.resolvedDateRange;
    return mcpResponse({
      text:
        `Organic search overview from ${result.source.provider} for ${startDate} through ${endDate}, compared with ${result.request.previousDateRange.startDate} through ${result.request.previousDateRange.endDate}. bounceRate is a fraction of visits.\n${totals}` +
        sources("Search engines", result.searchEngines) +
        sources("AI assistants (not in the totals)", result.aiAssistants),
      meta: buildProjectMeta(context, args.projectId),
      structuredContent: result,
    });
  }),
};

const landingPagesInputSchema = z.strictObject({
  projectId: projectIdSchema,
  startDate: dateSchema.optional(),
  endDate: dateSchema.optional(),
  limit: z.number().int().min(1).max(500).optional().default(50),
});
type LandingPagesArgs = z.infer<typeof landingPagesInputSchema>;

export const getPrivacyAnalyticsOrganicLandingPagesTool = {
  name: "get_privacy_analytics_organic_landing_pages",
  config: {
    title: "Get Umami or Plausible organic landing pages",
    description:
      "Get the pages visitors enter the site on when they arrive from a search engine, most visitors first, for a site tracked with Umami or Plausible. Defaults to the last 28 complete UTC days. Umami counts a visitor once per search engine they came from and does not report visits per page. Reads only the project's connected Umami or Plausible site. Uses no credits. For totals, use get_privacy_analytics_organic_overview.",
    inputSchema: landingPagesInputSchema,
    outputSchema: looseObjectOutputSchema,
    annotations,
  },
  handler: withMcpProjectAuth(async (args: LandingPagesArgs, context) => {
    const result = await PrivacyAnalyticsService.getOrganicLandingPages(args);
    const { startDate, endDate } = result.request.resolvedDateRange;
    return mcpResponse({
      text:
        `Organic landing pages from ${result.source.provider} for ${startDate} through ${endDate}.\n` +
        formatMcpTable(result.rows, [
          { header: "page", value: (row) => row.page },
          { header: "visitors", value: (row) => row.visitors },
          { header: "visits", value: (row) => row.visits },
        ]),
      meta: buildProjectMeta(context, args.projectId),
      structuredContent: result,
    });
  }),
};

const providerSchema = z
  .enum(["umami", "plausible"])
  .describe("Which analytics tool the site is tracked with.");
const credentialInputSchema = {
  provider: providerSchema,
  baseUrl: z
    .string()
    .trim()
    .min(1)
    .max(500)
    .describe(
      "The server address, e.g. https://plausible.io for hosted Plausible. A copied API address works too.",
    ),
  username: z
    .string()
    .trim()
    .max(200)
    .optional()
    .describe("Umami only: the login username."),
  secret: z
    .string()
    .min(1)
    .max(500)
    .describe("The Umami password or the Plausible Stats API key."),
};

const setConnectionInputSchema = z.strictObject({
  projectId: projectIdSchema,
  ...credentialInputSchema,
  siteId: z
    .string()
    .trim()
    .min(1)
    .max(200)
    .describe(
      "The Umami website ID, or the Plausible site domain as Plausible shows it.",
    ),
});
type SetConnectionArgs = z.infer<typeof setConnectionInputSchema>;

export const setPrivacyAnalyticsConnectionTool = {
  name: "set_privacy_analytics_connection",
  config: {
    title: "Connect a project to Umami or Plausible",
    description:
      "Connect a project to an Umami or Plausible site, the same as the Integrations page: the login or API key is tested against the server first, then saved encrypted. Replaces the project's previous Umami or Plausible connection. The credentials are never returned. Requires permission to manage integrations. Uses no credits. To find the Umami website ID or Plausible domain, use list_privacy_analytics_sites.",
    inputSchema: setConnectionInputSchema,
    outputSchema: z.looseObject({
      ok: z.boolean(),
      projectId: z.string(),
      provider: providerSchema.optional(),
      siteId: z.string().optional(),
      problem: z.string().optional(),
      ...optionalMetaOutputSchema,
    }),
    annotations: {
      readOnlyHint: false,
      idempotentHint: true,
      openWorldHint: true,
      destructiveHint: true,
    },
  },
  handler: withMcpProjectAuth(async (args: SetConnectionArgs, context) => {
    requireOrgPermission(context.auth, { integration: ["manage"] });
    const result = await PrivacyAnalyticsService.connect({
      ...args,
      userId: context.auth.userId,
    });
    const meta = buildProjectMeta(context, args.projectId);
    if ("problem" in result) {
      return mcpResponse({
        text: `Not connected: ${result.problem}`,
        meta,
        structuredContent: {
          ok: false,
          projectId: args.projectId,
          problem: result.problem,
        },
      });
    }
    return mcpResponse({
      text: `Project ${args.projectId} is now connected to ${args.provider} site ${args.siteId}.`,
      meta,
      structuredContent: {
        ok: true,
        projectId: args.projectId,
        provider: args.provider,
        siteId: args.siteId,
      },
    });
  }),
};

const listSitesInputSchema = z.strictObject({
  projectId: projectIdSchema,
  ...credentialInputSchema,
});
type ListSitesArgs = z.infer<typeof listSitesInputSchema>;

export const listPrivacyAnalyticsSitesTool = {
  name: "list_privacy_analytics_sites",
  config: {
    title: "List Umami or Plausible sites",
    description:
      "List the sites an Umami or Plausible login can read, with each site's ID and domain, so you can pass the right siteId to set_privacy_analytics_connection. Nothing is saved. Plausible only lists sites when the server offers its Sites API; otherwise sites comes back null and you take the domain from the user. Requires permission to manage integrations, because it uses the credentials you pass. Uses no credits.",
    inputSchema: listSitesInputSchema,
    outputSchema: z.looseObject({
      ok: z.boolean(),
      sites: z
        .array(z.looseObject({ id: z.string(), domain: z.string() }))
        .nullable()
        .optional(),
      problem: z.string().optional(),
      ...optionalMetaOutputSchema,
    }),
    annotations: {
      readOnlyHint: true,
      openWorldHint: true,
      destructiveHint: false,
    },
  },
  handler: withMcpProjectAuth(async (args: ListSitesArgs, context) => {
    requireOrgPermission(context.auth, { integration: ["manage"] });
    const { projectId, ...credentials } = args;
    const result = await PrivacyAnalyticsService.listSites(credentials);
    const meta = buildProjectMeta(context, projectId);
    if ("problem" in result) {
      return mcpResponse({
        text: `Couldn't list sites: ${result.problem}`,
        meta,
        structuredContent: { ok: false, problem: result.problem },
      });
    }
    return mcpResponse({
      text: result.sites
        ? formatMcpTable(result.sites, [
            { header: "id", value: (site) => site.id },
            { header: "domain", value: (site) => site.domain },
          ])
        : "This server has no Sites API for this key. Use the site domain as the user gives it.",
      meta,
      structuredContent: { ok: true, sites: result.sites },
    });
  }),
};
