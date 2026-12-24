import { auth } from "@modelcontextprotocol/client";
import { z } from "zod";
import { canWorkInProjects } from "@/lib/org-permissions";
import { resolveUserContextFromHeaders } from "@/middleware/ensure-user/resolve";
import type { AgentOwner } from "@/server/features/agent/access";
import { ProjectService } from "@/server/features/projects/services/ProjectService";
import { decryptSecret, encryptSecret } from "@/server/lib/apiKeyEncryption";
import { AppError, describeError } from "@/server/lib/errors";
import {
  consumeOAuthState,
  newOAuthState,
  saveOAuthState,
} from "@/server/lib/oauthState";
import { getPublicOrigin } from "@/server/mcp/public-origin";
import {
  WEBSITE_PROVIDER_NAMES,
  WebsiteConnectError,
  WebsiteProvider,
} from "@/shared/websites";
import { WebsiteConnectionRepository } from "./WebsiteConnectionRepository";
import { WebsiteConnectionService } from "./WebsiteConnectionService";
import { websiteFetch } from "./websiteClient";
import {
  encryptGrant,
  grantProvider,
  grantSchema,
  type WebsiteGrant,
} from "./websiteGrant";
import { WEBSITE_SERVERS } from "./websiteServers";

const FLOW = "website-link";

const pendingSchema = z.object({
  userId: z.string(),
  projectId: z.string(),
  provider: z.enum(WebsiteProvider),
  grant: grantSchema,
});

const redirectUrl = (origin: string) => `${origin}/api/websites/oauth/callback`;

/**
 * Registers OpenSEO with the provider and returns its consent page. The
 * sign-in in progress waits in the single-use state, so a connection that
 * works now keeps working until the member finishes.
 */
export async function startWebsiteSignIn(
  owner: AgentOwner,
  provider: WebsiteProvider,
  request: Request,
) {
  await WebsiteConnectionService.requireEnabled(owner);
  const state = newOAuthState();
  const grant: WebsiteGrant = {};
  const { url, scope } = WEBSITE_SERVERS[provider];
  let consentUrl: string | undefined;
  try {
    await auth(
      {
        ...grantProvider(grant, redirectUrl(getPublicOrigin(request))),
        state: () => state,
        redirectToAuthorization: (location) => {
          consentUrl = location.href;
        },
      },
      { serverUrl: url, scope, fetchFn: websiteFetch },
    );
  } catch (error) {
    console.warn(
      `websites.sign-in-start-failed (${provider}): ${describeError(error)}`,
    );
  }
  if (!consentUrl)
    throw new AppError(
      "UPSTREAM_UNAVAILABLE",
      `Couldn't reach ${WEBSITE_PROVIDER_NAMES[provider]}.`,
    );
  const pending: z.infer<typeof pendingSchema> = {
    userId: owner.userId,
    projectId: owner.projectId,
    provider,
    grant,
  };
  await saveOAuthState({
    flow: FLOW,
    key: state,
    value: await encryptSecret(JSON.stringify(pending)),
  });
  return consentUrl;
}

function redirect(location: string) {
  return new Response(null, { status: 303, headers: { Location: location } });
}

/** The provider returns the member here after its consent page. */
export async function handleWebsiteOAuthCallback(request: Request) {
  const params = new URL(request.url).searchParams;
  // Consumed before the user check, so a state presented by the wrong session
  // is burned rather than left for a second attempt.
  const saved = await consumeOAuthState({
    flow: FLOW,
    key: params.get("state"),
  });
  if (!saved) return redirect("/auth-error?error=state_mismatch");
  const { projectId, provider, grant, userId } = pendingSchema.parse(
    JSON.parse(await decryptSecret(saved)),
  );
  const context = await resolveUserContextFromHeaders(request.headers);
  const owner = { ...context, projectId };
  if (
    context.userId !== userId ||
    !canWorkInProjects(context.role) ||
    !(await ProjectService.getAccessibleProject(context, projectId)) ||
    !(await WebsiteConnectionService.isEnabled(owner))
  )
    return redirect("/auth-error?error=state_mismatch");

  const finish = (result: Record<string, string>) =>
    redirect(
      `/p/${encodeURIComponent(projectId)}/settings/integrations?${new URLSearchParams({ website: provider, ...result }).toString()}`,
    );
  const code = params.get("code");
  if (!code)
    return finish({
      websiteError:
        params.get("error") === "access_denied"
          ? WebsiteConnectError.Denied
          : WebsiteConnectError.Failed,
    });
  try {
    await auth(
      {
        ...grantProvider(grant, redirectUrl(getPublicOrigin(request))),
        redirectToAuthorization: () => {
          throw new Error("The provider refused the authorization code");
        },
      },
      {
        serverUrl: WEBSITE_SERVERS[provider].url,
        authorizationCode: code,
        iss: params.get("iss") ?? undefined,
        fetchFn: websiteFetch,
      },
    );
    await WebsiteConnectionRepository.saveSignIn(
      owner,
      provider,
      await encryptGrant({ client: grant.client, tokens: grant.tokens }),
    );
  } catch (error) {
    console.warn(
      `websites.sign-in-failed (${provider}): ${describeError(error)}`,
    );
    return finish({ websiteError: WebsiteConnectError.Failed });
  }
  return finish({});
}
