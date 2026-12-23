import { mozEnabled } from "@/server/lib/moz/config";
import { createServerFn } from "@tanstack/react-start";
import { MozBacklinksService } from "@/server/features/backlinks/services/MozBacklinksService";
import {
  requireAuthenticatedContext,
  requireProjectContext,
} from "@/serverFunctions/middleware";
import {
  mozBacklinksOverviewInputSchema,
  mozLinkingDomainsPageRequestSchema,
  mozLinksPageRequestSchema,
  mozTopPagesPageRequestSchema,
} from "@/types/schemas/mozBacklinks";

export const getMozEnabled = createServerFn({ method: "GET" })
  .middleware(requireAuthenticatedContext)
  .handler(({ context }) => mozEnabled(context));

export const getMozBacklinksOverview = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(mozBacklinksOverviewInputSchema)
  .handler(({ data, context }) =>
    MozBacklinksService.overview(
      { target: data.target, scope: data.scope },
      context,
    ),
  );

export const getMozBacklinksLinks = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(mozLinksPageRequestSchema)
  .handler(({ data, context }) => MozBacklinksService.linksPage(data, context));

export const getMozLinkingDomains = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(mozLinkingDomainsPageRequestSchema)
  .handler(({ data, context }) =>
    MozBacklinksService.linkingDomainsPage(data, context),
  );

export const getMozTopPages = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(mozTopPagesPageRequestSchema)
  .handler(({ data, context }) =>
    MozBacklinksService.topPagesPage(data, context),
  );
