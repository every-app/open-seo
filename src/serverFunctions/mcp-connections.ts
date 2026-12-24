import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { z } from "zod";
import { getConsentPromptExperiment } from "@/server/features/activation/mcpActivation";
import {
  McpConnectionsService,
  revokeMcpConnectionSchema,
} from "@/server/mcp/connections";
import { getConsentRequest } from "@/server/mcp/oauth-provider";
import {
  requireAuthenticatedContext,
  requireAuthenticatedRead,
} from "@/serverFunctions/middleware";

export const getMcpConsentRequest = createServerFn({ method: "GET" })
  .middleware(requireAuthenticatedRead)
  .validator(z.object({ query: z.string() }))
  .handler(({ data }) => getConsentRequest(getRequest(), data.query));

// The optional prompt must never delay the permission decision.
export const getMcpConsentPrompt = createServerFn({ method: "GET" })
  .middleware(requireAuthenticatedRead)
  .handler(({ context }) => getConsentPromptExperiment(context.userId));

export const listMcpConnections = createServerFn({ method: "GET" })
  .middleware(requireAuthenticatedContext)
  .handler(({ context }) =>
    McpConnectionsService.listMcpConnections(context.userId),
  );

export const revokeMcpConnection = createServerFn({ method: "POST" })
  .middleware(requireAuthenticatedContext)
  .validator(revokeMcpConnectionSchema)
  .handler(({ data, context }) =>
    McpConnectionsService.revokeMcpConnection(context.userId, data),
  );
