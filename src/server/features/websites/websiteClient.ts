import {
  Client,
  StreamableHTTPClientTransport,
  type OAuthClientProvider,
} from "@modelcontextprotocol/client";
import { AppError, describeError } from "@/server/lib/errors";
import { WEBSITE_PROVIDER_NAMES } from "@/shared/websites";
import {
  WebsiteConnectionRepository,
  type WebsiteConnection,
} from "./WebsiteConnectionRepository";
import {
  decryptGrant,
  encryptGrant,
  grantProvider,
  type WebsiteGrant,
} from "./websiteGrant";
import { WEBSITE_SERVERS } from "./websiteServers";

// WordPress.com has taken over eight seconds to answer a simple read.
const TIMEOUT_MS = 45_000;

/** Runs one tool on the provider's MCP server and returns its text blocks. */
export type CallWebsiteTool = (
  name: string,
  args: Record<string, unknown>,
) => Promise<string[]>;

/** Fetch that gives up, for requests the MCP client puts no limit on. */
export const websiteFetch = (input: string | URL, init?: RequestInit) => {
  const timeout = AbortSignal.timeout(TIMEOUT_MS);
  return fetch(input, {
    ...init,
    signal: init?.signal ? AbortSignal.any([init.signal, timeout]) : timeout,
  });
};

function signInAgainError(name: string) {
  return new AppError(
    "VALIDATION_ERROR",
    `The ${name} sign-in has expired. Sign in again in Project settings → Integrations → Website management.`,
  );
}

/**
 * The connection's tokens for the MCP client, which refreshes them when the
 * server refuses one. Every rotation is saved before the next request. When
 * the provider refuses the refresh token too, the grant is cleared, so the
 * settings page asks for a new sign-in.
 */
function connectionAuth(
  connection: WebsiteConnection,
  initial: { encrypted: string; grant: WebsiteGrant },
): OAuthClientProvider {
  const name = WEBSITE_PROVIDER_NAMES[connection.provider];
  const { grant } = initial;
  let { encrypted } = initial;
  // Never used: a refresh doesn't redirect. The library needs one to treat
  // this as a member's sign-in rather than a machine's.
  const base = grantProvider(grant, "https://localhost/");
  return {
    ...base,
    async saveTokens(tokens) {
      grant.tokens = tokens;
      const next = await encryptGrant({ client: grant.client, tokens });
      if (
        await WebsiteConnectionRepository.replaceGrant(
          connection.id,
          encrypted,
          next,
        )
      )
        encrypted = next;
    },
    async invalidateCredentials(scope) {
      // A refused client is followed by its tokens.
      if (scope !== "tokens") return;
      const cleared = await WebsiteConnectionRepository.replaceGrant(
        connection.id,
        encrypted,
        null,
      );
      grant.tokens = undefined;
      if (cleared) return;
      // Another request already rotated the tokens. Use those.
      const row = await WebsiteConnectionRepository.get(
        connection,
        connection.provider,
      );
      if (!row?.encryptedGrant) return;
      encrypted = row.encryptedGrant;
      Object.assign(grant, await decryptGrant(encrypted));
    },
    redirectToAuthorization() {
      // Reached when a refresh is refused, which cleared the tokens, or when
      // the provider couldn't be reached, which kept them.
      if (!grant.tokens?.refresh_token) throw signInAgainError(name);
      throw new AppError(
        "UPSTREAM_UNAVAILABLE",
        `${name} didn't respond. Try again in a moment.`,
      );
    },
  };
}

/** Opens the connection's MCP session for the length of `use`. */
export async function withWebsiteClient<T>(
  connection: WebsiteConnection,
  use: (call: CallWebsiteTool) => Promise<T>,
): Promise<T> {
  const name = WEBSITE_PROVIDER_NAMES[connection.provider];
  if (!connection.encryptedGrant) throw signInAgainError(name);
  const authProvider = connectionAuth(connection, {
    encrypted: connection.encryptedGrant,
    grant: await decryptGrant(connection.encryptedGrant),
  });
  const client = new Client({ name: "openseo", version: "1.0.0" });
  try {
    await client.connect(
      new StreamableHTTPClientTransport(
        new URL(WEBSITE_SERVERS[connection.provider].url),
        { authProvider, fetch: websiteFetch },
      ),
    );
    return await use(async (tool, args) => {
      const result = await client.callTool(
        { name: tool, arguments: args },
        { timeout: TIMEOUT_MS },
      );
      const blocks = result.content.flatMap((part) =>
        part.type === "text" ? [part.text] : [],
      );
      // The provider's own words say what to fix, such as a plan or a role.
      if (result.isError)
        throw new AppError(
          "VALIDATION_ERROR",
          `${name}: ${blocks.join(" ").slice(0, 600)}`,
        );
      return blocks;
    });
  } catch (error) {
    if (error instanceof AppError) throw error;
    console.warn(
      `websites.mcp-failed (${connection.provider}): ${describeError(error)}`,
    );
    throw new AppError(
      "UPSTREAM_UNAVAILABLE",
      `${name} didn't respond. Try again in a moment.`,
    );
  } finally {
    await client.close();
  }
}
