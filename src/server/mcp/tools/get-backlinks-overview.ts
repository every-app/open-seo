import { z } from "zod";
import type { BillingCustomerContext } from "@/server/billing/subscription";
import { BacklinksService } from "@/server/features/backlinks/services/BacklinksService";
import {
  backlinksOverviewSchema,
  backlinksTrendRowSchema,
  backlinksNewLostTrendRowSchema,
  referringDomainsPageResultSchema,
} from "@/server/features/backlinks/services/backlinksOverviewSchema";
import { normalizeBacklinksTarget } from "@/server/lib/dataforseoBacklinksTarget";
import { buildProjectMeta } from "@/server/mcp/context";
import { mcpResponse } from "@/server/mcp/formatters";
import { withMcpProjectAuth } from "@/server/mcp/project-auth";
import {
  formatMcpCell,
  formatMcpTable,
  type McpTableColumn,
} from "@/server/mcp/table";
import { errorCodeSchema } from "@/shared/error-codes";
import {
  DEFAULT_BACKLINKS_PAGE_SIZE,
  resolveBacklinksScope,
  type BacklinksLookupInput,
} from "@/types/schemas/backlinks";
import {
  backlinkInput,
  backlinkOutput,
  backlinkPage,
  resolveBacklinkProvider,
} from "./backlink-provider";
import { mozOverview } from "./moz-backlink-overview";

const inputSchema = {
  ...backlinkInput,
  hideSpam: z
    .boolean()
    .optional()
    .describe("Hide likely spam in the domain sample only. Defaults to true."),
};

type Args = z.infer<z.ZodObject<typeof inputSchema>>;

const metric = z.number().nullable().optional();
const domainSchema = referringDomainsPageResultSchema.shape.rows.element
  .loose()
  .extend({
    nofollowPages: metric,
    redirectPages: metric,
    lostPages: metric,
  });
const overviewSchema = backlinksOverviewSchema.loose().extend({
  summary: backlinksOverviewSchema.shape.summary.loose().extend({
    rank: z
      .number()
      .nullable()
      .describe("Authority for this scope. Scores vary by index."),
    domainAuthority: metric,
    pageAuthority: metric,
    nofollowPages: metric,
    lostPages: metric,
    nofollowReferringDomains: metric,
    lastCrawled: z.string().nullable().optional(),
    httpCode: metric,
    title: z.string().nullable().optional(),
  }),
  historyErrorCode: errorCodeSchema.nullable().optional(),
  trends: z.array(
    backlinksTrendRowSchema.loose().extend({ referringPages: metric }),
  ),
  newLostTrends: z.array(
    backlinksNewLostTrendRowSchema.loose().extend({
      newReferringPages: metric,
      lostReferringPages: metric,
    }),
  ),
});
const outputSchema = z.looseObject({
  ...backlinkOutput,
  scopeNote: z.string().optional(),
  // Keep the summary at the path existing callers read.
  overview: z.looseObject({ overview: overviewSchema }),
  referringDomains: backlinkPage
    .extend({
      rows: z.array(domainSchema),
      hasMore: z
        .boolean()
        .describe("More domains exist. This sample has no next page."),
    })
    .optional(),
});
type Result = z.infer<typeof outputSchema>;

const domainColumns: McpTableColumn<z.infer<typeof domainSchema>>[] = [
  { header: "domain", value: (row) => row.domain },
  { header: "backlinks", value: (row) => row.backlinks },
  { header: "referring pages", value: (row) => row.referringPages },
  { header: "domain authority", value: (row) => row.rank },
  { header: "spam", value: (row) => row.spamScore },
  { header: "broken", value: (row) => row.brokenBacklinks },
  { header: "first seen", value: (row) => row.firstSeen?.slice(0, 10) },
];

function metricLine(
  label: string,
  value?: number | null,
  gained?: number | null,
  lost?: number | null,
) {
  if (value == null) return [];
  const changes = [
    ...(gained == null ? [] : [`new ${formatMcpCell(gained)}`]),
    ...(lost == null ? [] : [`lost ${formatMcpCell(lost)}`]),
  ];
  return [
    `- ${label}: ${formatMcpCell(value)}${changes.length ? ` (${changes.join(" / ")})` : ""}`,
  ];
}

function formatOverview({
  provider,
  target,
  scope,
  scopeNote,
  overview,
  referringDomains,
}: Result) {
  const { summary: s, historyErrorCode } = overview.overview;
  const page = scope === "exact_url";
  const pages = provider === "moz";
  return [
    `Backlinks overview for ${target} (provider: ${provider}, scope: ${scope})`,
    ...(scopeNote ? [scopeNote] : []),
    ...metricLine(
      "referring domains",
      s.referringDomains,
      s.newReferringDomains,
      s.lostReferringDomains,
    ),
    ...metricLine("nofollow referring domains", s.referringDomainsNofollow),
    ...metricLine("nofollow main domains", s.referringMainDomainsNofollow),
    ...(pages
      ? metricLine("linking pages", s.referringPages)
      : metricLine("backlinks", s.backlinks, s.newBacklinks, s.lostBacklinks)),
    ...metricLine(page ? "page authority" : "domain authority", s.rank),
    ...(pages
      ? metricLine("spam score", s.targetSpamScore)
      : metricLine("link spam score", s.backlinksSpamScore)),
    ...(!pages ? metricLine("linking pages", s.referringPages) : []),
    ...metricLine("broken links", s.brokenBacklinks),
    ...metricLine("broken pages", s.brokenPages),
    ...(!pages ? metricLine("site spam score", s.targetSpamScore) : []),
    ...metricLine("nofollow pages", s.nofollowPages),
    ...metricLine("lost linking pages", s.lostPages),
    ...metricLine(
      page ? "domain authority" : "homepage authority",
      page ? s.domainAuthority : s.pageAuthority,
    ),
    ...(historyErrorCode ? ["History is unavailable for this lookup."] : []),
    ...(referringDomains
      ? [
          "",
          referringDomains.rows.length
            ? `Referring domains (sample of ${referringDomains.rows.length})\n${formatMcpTable(referringDomains.rows, domainColumns)}`
            : "No matching domains in this sample.",
        ]
      : []),
  ].join("\n");
}

async function dataForSeoOverview(
  lookup: BacklinksLookupInput,
  billing: BillingCustomerContext,
  hideSpam: boolean,
) {
  const { scope } = normalizeBacklinksTarget(lookup.target, {
    scope: lookup.scope,
  });
  // The referring-domains endpoint cannot filter by URL prefix.
  const [{ overview }, referringDomains] = await Promise.all([
    BacklinksService.profileOverview(lookup, billing),
    scope === "subfolder"
      ? undefined
      : BacklinksService.profileReferringDomainsPage(
          {
            ...lookup,
            page: 1,
            pageSize: DEFAULT_BACKLINKS_PAGE_SIZE,
            sortField: "rank",
            sortOrder: "desc",
            filters: {},
          },
          billing,
          { hideSpam },
        ),
  ]);
  return { overview, referringDomains };
}

export const getBacklinksOverviewTool = {
  name: "get_backlinks_overview",
  config: {
    title: "Get backlinks overview",
    description:
      "Get backlink counts, authority, trends and up to 50 referring domains ranked by authority. See overview.overview.summary for totals and get_backlinks_profile for source URLs. Costs up to 115 credits per uncached lookup.",
    inputSchema,
    outputSchema,
    annotations: {
      readOnlyHint: false,
      openWorldHint: true,
      destructiveHint: false,
    },
  },
  handler: withMcpProjectAuth(async (args: Args, context) => {
    const lookup = {
      target: args.target,
      scope: args.scope ? resolveBacklinksScope(args.scope) : undefined,
    };
    const provider = await resolveBacklinkProvider(
      args.provider,
      context.billing,
      lookup,
    );
    const load = provider === "moz" ? mozOverview : dataForSeoOverview;
    const { overview, referringDomains } = await load(
      lookup,
      context.billing,
      args.hideSpam ?? true,
    );
    const { displayTarget, scope } = overview;
    const scopeNote =
      scope === "subfolder"
        ? "Subfolder counts use filtered links. Authority, trends and the domain sample are unavailable."
        : !referringDomains
          ? "These totals exclude subdomains. For a host-only domain sample, start a new lookup with provider dataforseo."
          : provider === "dataforseo" && scope === "domain"
            ? "The summary excludes subdomains. Trends include them."
            : undefined;
    const result = {
      provider,
      target: displayTarget,
      scope,
      scopeNote,
      overview: { overview },
      referringDomains,
    };
    return mcpResponse({
      text: formatOverview(result),
      meta: buildProjectMeta(
        context,
        args.projectId,
        `/p/${args.projectId}/backlinks`,
        {
          target: args.target,
          scope,
          provider,
          includeSpam: args.hideSpam === false ? "true" : undefined,
        },
      ),
      structuredContent: result,
    });
  }),
};
