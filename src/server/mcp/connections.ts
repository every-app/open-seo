import { CimdFetchError } from "@cloudflare/workers-oauth-provider";
import { sortBy } from "remeda";
import { z } from "zod";
import { getAuth } from "@/lib/auth";
import { getCapturedOAuthHelpers } from "@/server/mcp/oauth-provider";
import { getWebChat } from "@/server/mcp/web-chat";
import {
  disconnectStripeConnection,
  listStripeConnections,
} from "@/server/stripe-projects/service";

// "Connected agents" in Settings: OAuth grants plus Stripe Projects links.
// OAuth grants live under the KV key grant:{userId}:{grantId}, so
// listUserGrants and revokeGrant can only ever reach the caller's own grants;
// Stripe links are queried by the caller's user id the same way.

const connectionMetadataSchema = z.looseObject({
  organizationId: z.string().optional(),
});

async function listOAuthConnections(userId: string) {
  const oauth = getCapturedOAuthHelpers();
  const { items: grants } = await oauth.listUserGrants(userId);

  return Promise.all(
    grants.map(async (grant) => {
      const client = await oauth
        .lookupClient(grant.clientId)
        .catch((error: unknown) => {
          if (error instanceof CimdFetchError) return null;
          throw error;
        });
      return {
        kind: "oauth" as const,
        id: grant.id,
        clientName: client?.clientName ?? "MCP client",
        webChat: getWebChat(client?.redirectUris ?? []),
        // The provider stores Unix seconds.
        createdAt: grant.createdAt * 1000,
        // Named on the client from the organizations the user belongs to,
        // the same way the API keys table does it.
        organizationId:
          connectionMetadataSchema.safeParse(grant.metadata).data
            ?.organizationId ?? null,
      };
    }),
  );
}

async function listMcpConnections(userId: string) {
  const oauthConnections = await listOAuthConnections(userId);
  const stripeConnections = (await listStripeConnections(userId)).map(
    (connection) => ({
      kind: "stripe" as const,
      id: `stripe:${connection.organizationId}:${connection.stripeAccountId}`,
      clientName: "Stripe Projects",
      webChat: null,
      createdAt: Date.parse(connection.createdAt),
      organizationId: connection.organizationId,
      stripeAccountId: connection.stripeAccountId,
    }),
  );

  return sortBy(
    [...oauthConnections, ...stripeConnections],
    [(connection) => connection.createdAt, "desc"],
  );
}

async function getConnectedAgent(
  { userId, organizationId }: { userId: string; organizationId: string },
  headers: Headers,
) {
  const connections = await listOAuthConnections(userId);
  const grant = sortBy(connections, [
    (connection) => connection.createdAt,
    "desc",
  ]).find((connection) => connection.organizationId === organizationId);
  if (grant) return { webChat: grant.webChat };

  // Manual setup can use an API key. Creating one isn't a connection.
  const { apiKeys } = await getAuth().api.listApiKeys({ headers });
  const connected = apiKeys.some(
    (key) =>
      key.enabled &&
      key.lastRequest &&
      (!key.expiresAt || key.expiresAt.getTime() > Date.now()) &&
      connectionMetadataSchema.safeParse(key.metadata).data?.organizationId ===
        organizationId,
  );
  return connected ? { webChat: null } : null;
}

export const revokeMcpConnectionSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("oauth"), grantId: z.string().min(1) }),
  z.object({
    kind: z.literal("stripe"),
    organizationId: z.string().min(1),
    stripeAccountId: z.string().min(1),
  }),
]);

// An OAuth client's next call gets 401 and it has to authorize again. Stripe
// gets 401 too, and the keys it handed out stop working.
async function revokeMcpConnection(
  userId: string,
  input: z.infer<typeof revokeMcpConnectionSchema>,
) {
  if (input.kind === "stripe") {
    await disconnectStripeConnection({
      userId,
      organizationId: input.organizationId,
      stripeAccountId: input.stripeAccountId,
    });
    return;
  }
  const { grantId } = input;
  const oauth = getCapturedOAuthHelpers();
  await oauth.revokeGrant(grantId, userId);
}

export const McpConnectionsService = {
  getConnectedAgent,
  listMcpConnections,
  revokeMcpConnection,
};
