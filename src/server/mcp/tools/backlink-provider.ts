import { z } from "zod";
import { researchScopeSchema } from "@/shared/researchScope";
import { projectIdSchema } from "@/server/mcp/schemas";
import { optionalMetaOutputSchema } from "@/server/mcp/output-schemas";
import {
  BACKLINKS_SCOPE_DESCRIPTION,
  type BacklinksRowsPageInput,
  type BacklinksLookupInput,
  type BacklinksStatus,
  backlinksLookupSchema,
  backlinksScopeWithLegacySchema,
} from "@/types/schemas/backlinks";
import { backlinksRowsPageResultSchema } from "@/server/features/backlinks/services/backlinksOverviewSchema";
import type { BillingCustomerContext } from "@/server/billing/subscription";
import { AppError } from "@/server/lib/errors";
import { mozEnabled } from "@/server/lib/moz/config";
import {
  backlinksProviderSchema,
  MOZ_PAGE_ROWS,
  toMozScope,
  type BacklinksProvider,
} from "@/shared/dataProviders";

export const backlinkInput = {
  projectId: projectIdSchema,
  target: backlinksLookupSchema.shape.target.describe(
    "Domain or URL to analyze.",
  ),
  scope: backlinksScopeWithLegacySchema
    .optional()
    .describe(BACKLINKS_SCOPE_DESCRIPTION),
  provider: backlinksProviderSchema
    .optional()
    .describe(
      "Defaults to moz when enabled, otherwise dataforseo. Moz counts linking pages. DataForSEO counts individual links. Keep the same provider for comparisons and pagination.",
    ),
};

export const backlinkOutput = {
  provider: backlinksProviderSchema,
  target: z.string(),
  scope: researchScopeSchema,
  ...optionalMetaOutputSchema,
};

export const backlinkPage = backlinksRowsPageResultSchema
  .loose()
  .omit({ rows: true })
  .extend({
    page: z.number().nullable(),
    fetchedAt: z.string().nullable(),
  });

export type ProfileInput = Omit<BacklinksRowsPageInput, "projectId"> & {
  status: BacklinksStatus;
};

export function mozBatch<T>(rows: T[], nextCursor: string | null) {
  return {
    rows,
    pageSize: MOZ_PAGE_ROWS,
    page: null,
    fetchedAt: null,
    totalCount: null,
    hasMore: Boolean(nextCursor),
  };
}

export async function resolveBacklinkProvider(
  requested: BacklinksProvider | undefined,
  customer: BillingCustomerContext,
  { target, scope }: BacklinksLookupInput,
): Promise<BacklinksProvider> {
  if (requested === "dataforseo") return requested;
  if (!(await mozEnabled(customer))) {
    if (requested === "moz")
      throw new AppError(
        "VALIDATION_ERROR",
        "Moz is unavailable for this account. Set provider to dataforseo.",
      );
    return "dataforseo";
  }
  if (scope === "subfolder")
    throw new AppError(
      "VALIDATION_ERROR",
      "Use provider dataforseo for subfolder searches or scope exact_url for one page.",
    );
  if (scope === "subdomains" && toMozScope(scope, target) === "domain")
    throw new AppError(
      "VALIDATION_ERROR",
      "Use provider dataforseo to include subdomains of a nested host, or scope domain for the host alone.",
    );
  return "moz";
}
