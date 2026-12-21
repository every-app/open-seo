import { DurableObject } from "cloudflare:workers";
import { withPgClient } from "@/db";
import { withDataforseoSlots } from "@/server/lib/dataforseo/request-slots";
import { AppError, toClientError } from "@/server/lib/errors";
import { streamTurn } from "./AgentService";

// One object per hosted turn owns the work independently of the HTTP stream.
// History, Stop and duplicate prevention all use the existing shared database.
// Never store session headers or replay paid work after a runtime reset.
export class AgentTurn extends DurableObject<Env> {
  async start(...args: Parameters<typeof streamTurn>) {
    try {
      return await withPgClient(() =>
        withDataforseoSlots(() => streamTurn(...args)),
      );
    } catch (error) {
      // RPC prefixes custom error names, which hides the bare code from the
      // server function's conflict and credit refusal handling.
      if (error instanceof AppError) throw toClientError(error);
      throw error;
    }
  }
}
