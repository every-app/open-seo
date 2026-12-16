import { z } from "zod";
import { BacklinksService } from "@/server/features/backlinks/services/BacklinksService";
import { mcpResponse } from "@/server/mcp/formatters";
import { buildProjectMeta } from "@/server/mcp/context";
import {
  looseObjectOutputSchema,
  optionalMetaOutputSchema,
} from "@/server/mcp/output-schemas";
import { withMcpProjectAuth } from "@/server/mcp/project-auth";
import {
  formatMcpCell,
  formatMcpTable,
  readPath,
  type McpTableColumn,
} from "@/server/mcp/table";
import { projectIdSchema } from "@/server/mcp/schemas";
import {
  BACKLINKS_SCOPE_DESCRIPTION,
  backlinksScopeWithLegacySchema,
  resolveBacklinksScope,
} from "@/types/schemas/backlinks";
import { normalizeBacklinksTarget } from "@/server/lib/dataforseo";
import { researchScopeSchema } from "@/shared/researchScope";

/** Provider timestamps look like "2019-03-05 07:34:01 +00:00"; the day is all a
 *  link-age column needs. */
function dayCell(value: unknown) {
  return formatMcpCell(value).slice(0, 10);
}

const REFERRING_DOMAIN_COLUMNS: McpTableColumn<unknown>[] = [
  { header: "domain", value: (row) => readPath(row, "domain") },
  { header: "backlinks", value: (row) => readPath(row, "backlinks") },
  {
    header: "referring pages",
    value: (row) => readPath(row, "referringPages"),
  },
  { header: "rank", value: (row) => readPath(row, "rank") },
  { header: "spam", value: (row) => readPath(row, "spamScore") },
  { header: "broken", value: (row) => readPath(row, "brokenBacklinks") },
  {
    header: "first seen",
    value: (row) => readPath(row, "firstSeen"),
    format: dayCell,
  },
];

const inputSchema = {
  projectId: projectIdSchema,
  target: z
    .string()
    .min(1)
    .describe(
      "Domain or URL to analyze (e.g. 'example.com' or 'https://example.com/blog').",
    ),
  scope: backlinksScopeWithLegacySchema
    .optional()
    .describe(BACKLINKS_SCOPE_DESCRIPTION),
  hideSpam: z
    .boolean()
    .optional()
    .describe("Filter out spammy referring domains. Defaults to true."),
} as const;

type Args = z.infer<z.ZodObject<typeof inputSchema>>;

/** Link velocity, appended to the total it belongs to. Dropped entirely when
 *  the provider returned neither side. */
function formatNewLost(newValue: unknown, lostValue: unknown) {
  if (newValue == null && lostValue == null) return "";
  return ` (new ${formatMcpCell(newValue)} / lost ${formatMcpCell(lostValue)})`;
}

/** Bullet for a metric the provider may not return at all — omitted rather
 *  than rendered as a bare "—" the reader has to interpret. */
function optionalMetric(label: string, value: unknown) {
  return value == null ? [] : [`- ${label}: ${formatMcpCell(value)}`];
}

export const getBacklinksOverviewTool = {
  name: "get_backlinks_overview",
  config: {
    title: "Get backlinks overview",
    description:
      "Summarize the backlink profile of a domain or page: total backlinks, referring domains, and top referring domains. Bare domains include subdomains by default; pass scope 'domain' to exclude them. Trend data always includes subdomains. Costs ~50 credits for a domain and ~25 for a single page. Self-hosted deployments need the Backlinks API enabled on their DataForSEO account. For the individual links, use get_backlinks_profile.",
    inputSchema,
    outputSchema: z.looseObject({
      target: z.string(),
      scope: researchScopeSchema,
      scopeNote: z.string().optional(),
      overview: looseObjectOutputSchema,
      referringDomains: looseObjectOutputSchema.optional(),
      ...optionalMetaOutputSchema,
    }),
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
    const spamOptions = { hideSpam: args.hideSpam ?? true };
    // referring_domains has no URL filter, so the per-domain breakdown is
    // skipped for subfolder scope (the referring-domain count in the summary
    // is still subfolder-accurate).
    const resolvedScope = normalizeBacklinksTarget(args.target, {
      scope: lookup.scope,
    }).scope;
    const [overview, refDomains] = await Promise.all([
      BacklinksService.profileOverview(lookup, context.billing),
      resolvedScope === "subfolder"
        ? Promise.resolve(null)
        : BacklinksService.profileReferringDomainsPage(
            {
              ...lookup,
              page: 1,
              pageSize: 100,
              sortField: "backlinks",
              sortOrder: "desc",
              filters: {},
            },
            context.billing,
            spamOptions,
          ),
    ]);
    const topDomains = refDomains?.rows ?? [];
    const summary = overview.overview.summary;
    const { displayTarget, scope } = overview.overview;
    // backlinks/history has no include_subdomains, so trend series stay
    // subdomain-inclusive even when the summary excludes subdomains.
    const scopeNote =
      scope === "domain"
        ? "Summary excludes subdomains; trend data includes subdomains (provider limitation)."
        : scope === "subfolder"
          ? "Counts are computed from filtered backlink totals; rank, trends, and the referring-domains breakdown aren't available for subfolders."
          : undefined;
    const text = [
      `Backlinks profile for ${displayTarget} (scope: ${scope}):`,
      ...(scopeNote ? [`Note: ${scopeNote}`] : []),
      `- backlinks: ${formatMcpCell(summary.backlinks)}${formatNewLost(
        summary.newBacklinks,
        summary.lostBacklinks,
      )}`,
      `- referring domains: ${formatMcpCell(
        summary.referringDomains,
      )}${formatNewLost(
        summary.newReferringDomains,
        summary.lostReferringDomains,
      )}`,
      `- referring pages: ${formatMcpCell(summary.referringPages)}`,
      ...optionalMetric(
        "nofollow referring domains",
        summary.referringDomainsNofollow,
      ),
      ...optionalMetric(
        "nofollow main domains",
        summary.referringMainDomainsNofollow,
      ),
      `- rank: ${formatMcpCell(summary.rank)}`,
      ...optionalMetric("broken backlinks", summary.brokenBacklinks),
      ...optionalMetric("broken pages", summary.brokenPages),
      ...optionalMetric("backlinks spam score", summary.backlinksSpamScore),
      ...optionalMetric("target spam score", summary.targetSpamScore),
      "",
      refDomains === null
        ? "Referring-domains breakdown unavailable for subfolder scope."
        : topDomains.length === 0
          ? spamOptions.hideSpam && (summary.referringDomains ?? 0) > 0
            ? `No referring domains are left after hiding spam, though the summary counts ${formatMcpCell(summary.referringDomains)}. Call again with hideSpam: false to list them.`
            : "No referring domains found."
          : `Referring domains (top ${topDomains.length} of ${formatMcpCell(summary.referringDomains)}):\n${formatMcpTable(topDomains, REFERRING_DOMAIN_COLUMNS)}`,
    ].join("\n");
    return mcpResponse({
      text,
      meta: buildProjectMeta(
        context,
        args.projectId,
        `/p/${args.projectId}/backlinks`,
        { target: args.target, scope },
      ),
      structuredContent: {
        target: displayTarget,
        scope,
        scopeNote,
        overview,
        referringDomains: refDomains ?? undefined,
      },
    });
  }),
};
