import { canWorkInProjects } from "@/lib/org-permissions";
import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { z } from "zod";
import { AgentService } from "@/server/features/agent/AgentService";
import { agentEnabled } from "@/server/features/agent/access";
import {
  CHAT_PAGE_SIZE,
  chatScope,
  feedbackSchema,
  historySchema,
  sendSchema,
} from "@/types/schemas/agent";
import { requireProjectRead, requireProjectContext } from "./middleware";

export const getAgentAccess = createServerFn({ method: "POST" })
  .middleware(requireProjectRead)
  .validator(chatScope)
  .handler(
    ({ context }) => canWorkInProjects(context.role) && agentEnabled(context),
  );

export const rateAgentReply = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(feedbackSchema)
  .handler(({ context, data }) =>
    AgentService.rate(context, data.id, data.rating),
  );

export const getChatHistory = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(historySchema)
  .handler(({ context, data }) => AgentService.history(context, data));

export const getChatUpdates = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(
    chatScope.extend({ ids: z.array(z.uuid()).min(1).max(CHAT_PAGE_SIZE) }),
  )
  .handler(({ context, data }) => AgentService.updates(context, data.ids));

export const getSuggestedQuestion = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(sendSchema.pick({ projectId: true, parentId: true }))
  .handler(({ context, data }) =>
    AgentService.suggestQuestion(context, data.parentId),
  );

export const sendMessage = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(sendSchema)
  .handler(({ context, data }) =>
    AgentService.send(context, data, getRequest()),
  );

export const stopReply = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(sendSchema.pick({ projectId: true, id: true }))
  .handler(({ context, data }) => AgentService.stop(context, data.id));
