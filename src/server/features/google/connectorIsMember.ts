import { and, eq, exists, type SQL } from "drizzle-orm";
import { db } from "@/db";
import {
  member,
  type ga4Connections,
  type gscConnections,
  type analyticsKeyConnections,
} from "@/db/schema";
import { usesBetterAuthServer } from "@/server/lib/runtime-env";

/**
 * A project's Search Console, GA4 or API-key analytics connection reads through the
 * grant or API key of the member who made it, so it only counts while that
 * member is still in the organization. Removing a member deletes their connections
 * (GoogleAccountService.disconnectMember); this is the check at read time, for
 * a connection that outlived its member anyway, such as one whose member left
 * before that cleanup existed. Modes without member rows (no login, Cloudflare
 * Access, Every App) have nobody to leave, so they filter nothing.
 */
export async function connectorIsMember(
  connections:
    | typeof gscConnections
    | typeof ga4Connections
    | typeof analyticsKeyConnections,
): Promise<SQL | undefined> {
  if (!(await usesBetterAuthServer())) return undefined;
  return exists(
    db
      .select({ id: member.id })
      .from(member)
      .where(
        and(
          eq(member.userId, connections.connectedByUserId),
          eq(member.organizationId, connections.organizationId),
        ),
      ),
  );
}
