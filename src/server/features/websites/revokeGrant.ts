import { describeError } from "@/server/lib/errors";
import type { WebsiteConnection } from "./WebsiteConnectionRepository";
import { websiteFetch } from "./websiteClient";
import { decryptGrant } from "./websiteGrant";
import { WEBSITE_SERVERS } from "./websiteServers";

/** Best effort: the saved tokens are already gone, which is what stops reads. */
export async function revokeGrant(connection: WebsiteConnection) {
  if (!connection.encryptedGrant) return;
  try {
    const { client, tokens } = await decryptGrant(connection.encryptedGrant);
    const token = tokens?.refresh_token ?? tokens?.access_token;
    if (!client || !token) return;
    const response = await websiteFetch(
      WEBSITE_SERVERS[connection.provider].revokeUrl,
      {
        method: "POST",
        body: new URLSearchParams({ token, client_id: client.client_id }),
      },
    );
    await response.body?.cancel();
    if (!response.ok) throw new Error(`Answered ${response.status}`);
  } catch (error) {
    console.warn(
      `websites.revoke-failed (${connection.provider}): ${describeError(error)}`,
    );
  }
}
