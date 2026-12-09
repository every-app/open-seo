import { waitUntil } from "cloudflare:workers";
import { z } from "zod";
import { requireOrgPermission } from "@/server/auth/org-gate";
import { markOnboardingMilestone } from "@/server/email/onboarding-drip";
import { Ga4Service } from "@/server/features/ga4/services/Ga4Service";
import { GscService } from "@/server/features/gsc/services/GscService";
import { captureServerEvent } from "@/server/lib/posthog";
import { buildProjectMeta } from "@/server/mcp/context";
import { mcpResponse } from "@/server/mcp/formatters";
import { optionalMetaOutputSchema } from "@/server/mcp/output-schemas";
import { withMcpProjectAuth } from "@/server/mcp/project-auth";
import { projectIdSchema } from "@/server/mcp/schemas";
import {
  buildConnectGscUrl,
  buildDashboardUrl,
  buildGuestSignUpUrl,
  GUEST_SIGN_UP_NOTE,
} from "@/server/mcp/urls";
import { captureMetaSetupStep, MetaSetupEvent } from "@/server/referrals/meta";
import { formatGscPlatformLabel } from "@/shared/gsc";

// MCP counterparts of the dashboard's "pick a Search Console property / GA4
// property" screens, so an agent can finish project setup after the user has
// connected Google in the dashboard. Everything goes through GscService and
// Ga4Service, the same code the listGscSites / setGscSite / listGa4Properties /
// setGa4Property server functions call, so the grant, verified-property and
// integration:manage checks are identical. No OAuth happens over MCP.
//
// A user can hold several Google grants, so the list tools group entries by
// account and the set tools take that accountId back.

const accountIdSchema = z
  .string()
  .trim()
  .min(1)
  .describe("accountId of the connected Google account from the list tool.");

const grantOutputShape = {
  accountId: z.string(),
  email: z.string().nullable(),
  requiresReconnect: z.boolean(),
  propertiesUnavailable: z.boolean(),
} as const;

// Both list and set call Google (site/property discovery and verification).
const listAnnotations = {
  readOnlyHint: true,
  openWorldHint: true,
  destructiveHint: false,
} as const;

// Setting replaces the project's previous binding. The caller can only bind
// through their own Google accounts, so one made by another member can't be
// put back.
const setAnnotations = {
  readOnlyHint: false,
  idempotentHint: true,
  openWorldHint: true,
  destructiveHint: true,
} as const;

function grantHeader(grant: {
  accountId: string;
  email: string | null;
  requiresReconnect: boolean;
  propertiesUnavailable: boolean;
}): string {
  return (
    `- account ${grant.accountId}` +
    (grant.email ? ` (${grant.email})` : "") +
    (grant.requiresReconnect ? " — needs reconnect" : "") +
    (grant.propertiesUnavailable ? " — properties unavailable" : "")
  );
}

// ---------------------------------------------------------------------------
// list_search_console_sites
// ---------------------------------------------------------------------------

export const listSearchConsoleSitesTool = {
  name: "list_search_console_sites",
  config: {
    title: "List Search Console sites",
    description:
      "List the Search Console properties (websites, domains, and verified YouTube/Instagram/TikTok/X platform properties) visible to each Google account the user has connected in the OpenSEO dashboard, and flag the one bound to the project. Use it to find the siteUrl (such as sc-domain:example.com or sc-creator-profile:...) and accountId to pass to set_search_console_site. It cannot connect a new Google account: connectUrl is the page where the user does that. Uses no credits.",
    inputSchema: { projectId: projectIdSchema } as const,
    outputSchema: z.looseObject({
      ok: z.boolean(),
      accounts: z.array(
        z.looseObject({
          ...grantOutputShape,
          apiDisabled: z.boolean(),
          sites: z.array(
            z.looseObject({
              siteUrl: z.string(),
              permissionLevel: z.string(),
              platformProperty: z
                .looseObject({
                  platform: z.string(),
                  handle: z.string().optional(),
                })
                .optional(),
              isSelected: z.boolean(),
            }),
          ),
        }),
      ),
      connectUrl: z.string(),
      ...optionalMetaOutputSchema,
    }),
    annotations: listAnnotations,
  },
  handler: withMcpProjectAuth(async (args: { projectId: string }, context) => {
    const connectUrl = buildConnectGscUrl(
      context.baseUrl,
      args.projectId,
      Boolean(context.auth.guestClaimToken),
    );
    const [siteList, connection] = await Promise.all([
      GscService.listSitesForUserWithGrantStatus(context.auth.userId),
      GscService.getConnection(args.projectId),
    ]);
    const accounts = siteList.accounts.map((grant) => ({
      ...grant,
      sites: grant.sites.map((site) => ({
        siteUrl: site.siteUrl,
        permissionLevel: site.permissionLevel,
        ...(site.platformProperty
          ? { platformProperty: site.platformProperty }
          : {}),
        // Connections made before accounts were recorded have no
        // gscAccountId; match them on the site alone.
        isSelected:
          connection?.siteUrl === site.siteUrl &&
          (connection.gscAccountId ?? grant.accountId) === grant.accountId,
      })),
    }));
    const text =
      accounts.length === 0
        ? `No Google account with Search Console access is connected to this OpenSEO user. Connect one here: ${connectUrl}`
        : accounts
            .map((grant) =>
              [
                grantHeader(grant),
                ...grant.sites.map((site) => {
                  const platformLabel = formatGscPlatformLabel(
                    site.platformProperty,
                  );
                  return (
                    `    ${site.siteUrl}` +
                    (platformLabel ? `  (${platformLabel})` : "") +
                    `  ${site.permissionLevel}` +
                    (site.isSelected ? "  [selected]" : "")
                  );
                }),
              ].join("\n"),
            )
            .join("\n") +
          (accounts.every((grant) => grant.sites.length === 0)
            ? `\nNo Search Console property is available from these accounts. The user can reconnect Google or connect another account here: ${connectUrl}`
            : "");
    return mcpResponse({
      text,
      meta: buildProjectMeta(context, args.projectId),
      structuredContent: { ok: true, accounts, connectUrl },
    });
  }),
};

// ---------------------------------------------------------------------------
// set_search_console_site
// ---------------------------------------------------------------------------

const setSiteInputSchema = {
  projectId: projectIdSchema,
  siteUrl: z
    .string()
    .trim()
    .min(1)
    .describe(
      "Search Console property exactly as list_search_console_sites returns it (e.g. sc-domain:example.com, https://www.example.com/, or sc-creator-profile:youtube.com/channel/...).",
    ),
  gscAccountId: accountIdSchema,
} as const;

type SetSiteArgs = z.infer<z.ZodObject<typeof setSiteInputSchema>>;

export const setSearchConsoleSiteTool = {
  name: "set_search_console_site",
  config: {
    title: "Set project Search Console site",
    description:
      "Set which verified Search Console property a project reads, through a Google account the user already connected in the OpenSEO dashboard. Pass the siteUrl and gscAccountId from list_search_console_sites. Replaces the project's previous binding. Requires permission to manage integrations. Uses no credits.",
    inputSchema: setSiteInputSchema,
    outputSchema: z.looseObject({
      ok: z.boolean(),
      projectId: z.string(),
      siteUrl: z.string(),
      platform: z.string().nullable().optional(),
      platformHandle: z.string().nullable().optional(),
      gscAccountId: z.string(),
      connectedByEmail: z.string().nullable(),
      ...optionalMetaOutputSchema,
    }),
    annotations: setAnnotations,
  },
  handler: withMcpProjectAuth(async (args: SetSiteArgs, context) => {
    requireOrgPermission(context.auth, { integration: ["manage"] });
    const connection = await GscService.setSite({
      projectId: args.projectId,
      organizationId: context.auth.organizationId,
      siteUrl: args.siteUrl,
      accountId: args.gscAccountId,
      userId: context.auth.userId,
    });
    // Same activation signals as the dashboard's setGscSite.
    await markOnboardingMilestone(context.auth, "gscConnected");
    await captureMetaSetupStep(
      MetaSetupEvent.SearchConsoleConnected,
      context.auth.organizationId,
    );
    waitUntil(
      captureServerEvent({
        distinctId: context.auth.userId,
        event: "gsc:property_select",
        organizationId: context.auth.organizationId,
        properties: { project_id: args.projectId, source: "mcp" },
      }),
    );
    const platformLabel = formatGscPlatformLabel({
      platform: connection.platform,
      handle: connection.platformHandle,
    });
    return mcpResponse({
      text: `Project ${args.projectId} is now bound to Search Console property ${connection.siteUrl}${platformLabel ? ` (${platformLabel})` : ""} via Google account ${args.gscAccountId}${connection.connectedAccountEmail ? ` (${connection.connectedAccountEmail})` : ""}.`,
      meta: buildProjectMeta(context, args.projectId),
      structuredContent: {
        ok: true,
        projectId: args.projectId,
        siteUrl: connection.siteUrl,
        ...(connection.platform
          ? {
              platform: connection.platform,
              platformHandle: connection.platformHandle ?? null,
            }
          : {}),
        gscAccountId: args.gscAccountId,
        connectedByEmail: connection.connectedAccountEmail,
      },
    });
  }),
};

// ---------------------------------------------------------------------------
// list_google_analytics_properties
// ---------------------------------------------------------------------------

export const listGoogleAnalyticsPropertiesTool = {
  name: "list_google_analytics_properties",
  config: {
    title: "List Google Analytics properties",
    description:
      "List the GA4 properties visible to each Google account the user has connected in the OpenSEO dashboard, and flag the one bound to the project. Use it to find the propertyId and accountId to pass to set_google_analytics_property. It cannot connect a new Google account: the user does that on the project's Integrations page. Uses no credits.",
    inputSchema: { projectId: projectIdSchema } as const,
    outputSchema: z.looseObject({
      ok: z.boolean(),
      accounts: z.array(
        z.looseObject({
          ...grantOutputShape,
          properties: z.array(
            z.looseObject({
              propertyId: z.string(),
              displayName: z.string(),
              accountDisplayName: z.string(),
              isSelected: z.boolean(),
            }),
          ),
        }),
      ),
      ...optionalMetaOutputSchema,
    }),
    annotations: listAnnotations,
  },
  handler: withMcpProjectAuth(async (args: { projectId: string }, context) => {
    const [propertyList, connection] = await Promise.all([
      Ga4Service.listPropertiesForUserWithGrantStatus(context.auth.userId),
      Ga4Service.getConnection(args.projectId),
    ]);
    const accounts = propertyList.accounts.map((grant) => ({
      ...grant,
      properties: grant.properties.map((property) => ({
        ...property,
        isSelected:
          connection?.ga4AccountId === grant.accountId &&
          connection.propertyId === property.propertyId,
      })),
    }));
    const integrationsPath = `/p/${args.projectId}/settings/integrations`;
    const text =
      accounts.length === 0
        ? context.auth.guestClaimToken
          ? `No Google account with Google Analytics access is connected to this OpenSEO user. Connecting one needs a full OpenSEO account, which the user can create (or sign in to) here: ${buildGuestSignUpUrl(context.baseUrl, integrationsPath)}. ${GUEST_SIGN_UP_NOTE}`
          : `No Google account with Google Analytics access is connected to this OpenSEO user. Connect one here: ${buildDashboardUrl(context.baseUrl, integrationsPath)}`
        : accounts
            .map((grant) =>
              [
                grantHeader(grant),
                ...grant.properties.map(
                  (property) =>
                    `    ${property.propertyId}  ${property.displayName} (${property.accountDisplayName})${property.isSelected ? "  [selected]" : ""}`,
                ),
              ].join("\n"),
            )
            .join("\n");
    return mcpResponse({
      text,
      meta: buildProjectMeta(context, args.projectId),
      structuredContent: { ok: true, accounts },
    });
  }),
};

// ---------------------------------------------------------------------------
// set_google_analytics_property
// ---------------------------------------------------------------------------

const setPropertyInputSchema = {
  projectId: projectIdSchema,
  propertyId: z
    .string()
    .trim()
    .min(1)
    .describe(
      'GA4 property exactly as list_google_analytics_properties returns it (e.g. "properties/123456789").',
    ),
  ga4AccountId: accountIdSchema,
} as const;

type SetPropertyArgs = z.infer<z.ZodObject<typeof setPropertyInputSchema>>;

export const setGoogleAnalyticsPropertyTool = {
  name: "set_google_analytics_property",
  config: {
    title: "Set project Google Analytics property",
    description:
      "Set which GA4 property a project reads, through a Google account the user already connected in the OpenSEO dashboard. Pass the propertyId and ga4AccountId from list_google_analytics_properties. Replaces the project's previous binding. Requires permission to manage integrations. Uses no credits.",
    inputSchema: setPropertyInputSchema,
    outputSchema: z.looseObject({
      ok: z.boolean(),
      projectId: z.string(),
      propertyId: z.string(),
      ga4AccountId: z.string(),
      propertyDisplayName: z.string().nullable(),
      connectedByEmail: z.string().nullable(),
      ...optionalMetaOutputSchema,
    }),
    annotations: setAnnotations,
  },
  handler: withMcpProjectAuth(async (args: SetPropertyArgs, context) => {
    requireOrgPermission(context.auth, { integration: ["manage"] });
    const connection = await Ga4Service.setProperty({
      projectId: args.projectId,
      organizationId: context.auth.organizationId,
      propertyId: args.propertyId,
      accountId: args.ga4AccountId,
      userId: context.auth.userId,
    });
    waitUntil(
      captureServerEvent({
        distinctId: context.auth.userId,
        event: "ga4:property_select",
        organizationId: context.auth.organizationId,
        properties: { project_id: args.projectId, source: "mcp" },
      }),
    );
    return mcpResponse({
      text: `Project ${args.projectId} is now bound to Google Analytics property ${connection.propertyId}${connection.propertyDisplayName ? ` (${connection.propertyDisplayName})` : ""} via Google account ${args.ga4AccountId}${connection.connectedAccountEmail ? ` (${connection.connectedAccountEmail})` : ""}.`,
      meta: buildProjectMeta(context, args.projectId),
      structuredContent: {
        ok: true,
        projectId: args.projectId,
        propertyId: connection.propertyId,
        ga4AccountId: args.ga4AccountId,
        propertyDisplayName: connection.propertyDisplayName,
        connectedByEmail: connection.connectedAccountEmail,
      },
    });
  }),
};
