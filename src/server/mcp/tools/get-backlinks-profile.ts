import type { BillingCustomerContext } from "@/server/billing/subscription";
import { z } from "zod";
import { BacklinksService } from "@/server/features/backlinks/services/BacklinksService";
import { backlinksRowsPageResultSchema } from "@/server/features/backlinks/services/backlinksOverviewSchema";
import { normalizeBacklinksTarget } from "@/server/lib/dataforseoBacklinksTarget";
import { AppError } from "@/server/lib/errors";
import { buildProjectMeta } from "@/server/mcp/context";
import { mcpResponse } from "@/server/mcp/formatters";
import { withMcpProjectAuth } from "@/server/mcp/project-auth";
import {
  formatMcpCell,
  formatMcpTable,
  type McpTableColumn,
} from "@/server/mcp/table";
import {
  backlinksRowsPageRequestSchema,
  backlinksRowsSortFieldSchema,
  backlinksStatusSchema,
  resolveBacklinksScope,
} from "@/types/schemas/backlinks";
import { mozLinksPageRequestSchema } from "@/types/schemas/mozBacklinks";
import {
  backlinkInput,
  backlinkOutput,
  backlinkPage,
  type ProfileInput,
  resolveBacklinkProvider,
} from "./backlink-provider";
import { mozProfile } from "./moz-backlink-profile";

const request = backlinksRowsPageRequestSchema.shape;
const inputSchema = {
  ...backlinkInput,
  cursor: mozLinksPageRequestSchema.shape.cursor
    .unwrap()
    .min(1)
    .optional()
    .describe(
      "Pass backlinks.nextCursor here with the same query, even after an empty batch. Omit page.",
    ),
  status: backlinksStatusSchema
    .optional()
    .describe("Return live (default), lost or all links."),
  page: request.page.describe(
    "Omit initially. For DataForSEO, send backlinks.page + 1 when hasMore is true and nextCursor is null.",
  ),
  pageSize: request.pageSize.describe(
    "Defaults to 50. Use provider=dataforseo for 100 or 200.",
  ),
  sortField: backlinksRowsSortFieldSchema
    .default("pageAuthority")
    .describe(
      "Defaults to pageAuthority. Use provider=dataforseo for firstSeen or rank (link authority).",
    ),
  sortOrder: request.sortOrder.describe(
    "Defaults to desc. Use provider=dataforseo for asc.",
  ),
  filters: request.filters.describe(
    "Match source URLs against any include term and no exclude terms (separate with commas or +). Use an exact host for domainFrom. Use provider=dataforseo for link authority filters or hideBroken.",
  ),
  mode: request.mode.describe(
    "One result per domain by default. Use as_is for all matches. Domains can repeat across batches.",
  ),
  hideSpam: request.hideSpam.describe(
    "Hide likely spam. Defaults to true. Unknown scores stay visible.",
  ),
};

type Args = z.infer<z.ZodObject<typeof inputSchema>>;

const rowSchema = backlinksRowsPageResultSchema.shape.rows.element
  .loose()
  .extend({
    rank: z
      .number()
      .nullable()
      .describe("Link authority, unavailable for linking pages."),
    isBroken: z.boolean().nullable(),
    relAttributes: z.array(z.string()).nullable(),
    lostAt: z.string().nullable().optional(),
    redirect: z.boolean().optional(),
  });
const profilePageSchema = backlinkPage.extend({
  rows: z.array(rowSchema),
  nextCursor: z.string().nullable(),
});
type ProfilePage = z.infer<typeof profilePageSchema>;
type Link = ProfilePage["rows"][number];

const columns: McpTableColumn<Link>[] = [
  { header: "linking page", value: (r) => r.urlFrom ?? r.domainFrom },
  { header: "anchor text", value: (r) => r.anchor },
  { header: "links to", value: (r) => r.urlTo },
  {
    header: "follow",
    value: (r) =>
      r.isDofollow == null ? null : r.isDofollow ? "dofollow" : "nofollow",
  },
  { header: "domain authority", value: (r) => r.domainFromRank },
  { header: "page authority", value: (r) => r.pageFromRank },
  { header: "link authority", value: (r) => r.rank },
  { header: "spam", value: (r) => r.spamScore },
  { header: "first seen", value: (r) => r.firstSeen?.slice(0, 10) },
  {
    header: "status",
    value: (r) =>
      [r.isLost && "lost", r.isBroken && "broken"].filter(Boolean).join(", ") ||
      "live",
  },
];

function formatPage(page: ProfilePage) {
  return [
    ...(page.page == null ? [] : [`- page: ${page.page}`]),
    `- page size: ${page.pageSize}`,
    `- rows returned: ${page.rows.length}`,
    ...(page.totalCount == null
      ? []
      : [`- total results: ${formatMcpCell(page.totalCount)}`]),
    `- has more: ${formatMcpCell(page.hasMore)}`,
    ...(page.nextCursor ? [`- next cursor: ${page.nextCursor}`] : []),
    "",
    page.rows.length
      ? formatMcpTable(page.rows, columns)
      : page.nextCursor
        ? "No matches in this batch. Repeat the same search with the next cursor."
        : "No matches in this batch.",
  ].join("\n");
}

async function dataForSeoProfile(
  input: ProfileInput,
  billing: BillingCustomerContext,
  hideSpam: boolean,
  cursor?: string,
) {
  if (cursor !== undefined)
    throw new AppError(
      "VALIDATION_ERROR",
      "Use page for DataForSEO or set provider to moz to continue a cursor.",
    );
  const { displayTarget, scope } = normalizeBacklinksTarget(input.target, {
    scope: input.scope,
  });
  const page = await BacklinksService.profileBacklinksPage(input, billing, {
    hideSpam,
  });
  return {
    displayTarget,
    scope,
    sort: input.sortField,
    backlinks: { ...page, nextCursor: null },
  };
}

export const getBacklinksProfileTool = {
  name: "get_backlinks_profile",
  config: {
    title: "Get backlinks profile",
    description:
      "List backlink sources, targets, anchors, authority and status. For a default lookup, send only projectId and target. Continue while backlinks.hasMore is true, using cursor when available. Use get_backlinks_overview for totals. Costs up to 45 credits per uncached page.",
    inputSchema,
    outputSchema: z.looseObject({
      ...backlinkOutput,
      backlinks: profilePageSchema,
    }),
    annotations: {
      readOnlyHint: false,
      openWorldHint: true,
      destructiveHint: false,
    },
  },
  handler: withMcpProjectAuth(async (args: Args, context) => {
    const scope = args.scope ? resolveBacklinksScope(args.scope) : undefined;
    const provider = await resolveBacklinkProvider(
      args.provider,
      context.billing,
      { target: args.target, scope },
    );
    if (args.filters.hideLost && args.status === "lost") {
      throw new AppError(
        "VALIDATION_ERROR",
        "Remove hideLost to request lost links.",
      );
    }
    const status = args.filters.hideLost ? "live" : (args.status ?? "live");
    const input = {
      target: args.target,
      scope,
      status,
      page: args.page,
      pageSize: args.pageSize,
      sortField: args.sortField,
      sortOrder: args.sortOrder,
      filters: args.filters,
      mode: args.mode,
    };
    const load = provider === "moz" ? mozProfile : dataForSeoProfile;
    const { backlinks, ...target } = await load(
      input,
      context.billing,
      args.hideSpam ?? true,
      args.cursor,
    );
    return mcpResponse({
      text: [
        `Backlinks profile for ${target.displayTarget} (provider: ${provider}, scope: ${target.scope}, status: ${status})`,
        formatPage(backlinks),
      ].join("\n"),
      meta: buildProjectMeta(
        context,
        args.projectId,
        `/p/${args.projectId}/backlinks`,
        {
          target: args.target,
          scope: target.scope,
          provider,
          sort: target.sort,
          order: args.sortOrder,
          includeSpam: args.hideSpam === false ? "true" : undefined,
          page: args.page > 1 ? args.page : undefined,
          size: args.pageSize,
          status: provider === "moz" ? status : undefined,
          view: input.mode === "as_is" ? "all" : undefined,
        },
      ),
      structuredContent: {
        provider,
        target: target.displayTarget,
        scope: target.scope,
        backlinks,
      },
    });
  }),
};
