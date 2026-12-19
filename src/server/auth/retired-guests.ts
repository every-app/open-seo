import type { DBAdapter, DBAdapterInstance } from "better-auth";
import { z } from "zod";
import { isGuestEmail } from "@/shared/guest-account";
import { GuestAccountRepository } from "./repositories/GuestAccountRepository";

const sessionIdentity = z.object({
  user: z.object({ id: z.string(), email: z.string() }),
});

// Better Auth reads the session and user together, including for its own
// organization endpoints. Reuse that read. Guests only received MCP grants,
// but a stored session for one must behave like a signed-out browser.
export function excludeGuestSessions(
  database: DBAdapterInstance,
): DBAdapterInstance {
  return (options) => {
    const adapter = database(options);
    return {
      ...adapter,
      async findOne<T>(input: Parameters<DBAdapter["findOne"]>[0]) {
        const result = await adapter.findOne<T>(input);
        if (input.model !== "session" || !input.join?.user || !result)
          return result;
        const user = sessionIdentity.safeParse(result).data?.user;
        if (!user || isGuestEmail(user.email)) return null;
        // Guest IDs were lowercase UUIDs without hyphens. Only that shape
        // needs a lookup to catch a placeholder whose address later changed.
        if (
          /^[a-f0-9]{32}$/.test(user.id) &&
          (await GuestAccountRepository.isRetiredUser(user.id))
        )
          return null;
        return result;
      },
    };
  };
}
