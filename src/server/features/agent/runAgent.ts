import { canWorkInProjects } from "@/lib/org-permissions";
import { wrapLanguageModel, Output, streamText, type ToolResultPart } from "ai";
import { z } from "zod";
import { resolveUserContextFromHeaders } from "@/middleware/ensure-user/resolve";
import type {
  EnsuredProject,
  EnsuredUserContext,
} from "@/middleware/ensure-user/types";
import {
  billResearchSpend,
  withResearchAdmission,
} from "@/server/billing/researchSpend";
import { toolCreditBudget } from "@/server/billing/toolCreditBudget";
import { AnalyticsConnectionService } from "@/server/features/analytics/services/AnalyticsConnectionService";
import { ProjectService } from "@/server/features/projects/services/ProjectService";
import { createWebsiteTools } from "@/server/features/websites/websiteTools";
import { AppError } from "@/server/lib/errors";
import {
  getAgentModel,
  interruptedGenerationCost,
  requireOpenRouterCostUsd,
} from "@/server/lib/openrouter";
import { captureServerError } from "@/server/lib/posthog";
import type { ToolContext } from "@/server/mcp/context";
import { AGENT_LOW_CREDITS } from "@/shared/billing";
import {
  GOAL_INTRO,
  LOOKUP_CREDITS,
  type Activity,
  StarterSkill,
  skillLabels,
  type Turn,
} from "@/types/schemas/agent";
import { createAgentTools, type AgentTool } from "./tools";
import { agentInstructions } from "./instructions";
import { addWebsiteEditTool, createConnectionTool } from "./connectionTool";
import { conversationContext } from "./conversationContext";
import { WEBSITE_PROVIDER_NAMES } from "@/shared/websites";
import { requireAgent } from "./access";

export type AgentContext = EnsuredUserContext & {
  project: EnsuredProject;
  projectId: string;
};
const MAX_TOOL_CALLS = 1000;
const LOW_CREDIT_GUIDANCE =
  "\nFew credits remain. Keep the answer concise and skip optional paid lookups.";
const streamHeader = z.object({ id: z.string().min(1) });
const discovery = z.object({ tools: z.array(z.object({ name: z.string() })) });

async function turnModel() {
  const provider = await getAgentModel();
  if (!provider) throw new AppError("AUTH_CONFIG_MISSING");
  // Skill loading and discovery run inside the SDK, before we dispatch project tools.
  let calls = 0;
  const model = wrapLanguageModel({
    model: provider,
    middleware: {
      specificationVersion: "v4",
      async wrapStream({ doStream }) {
        const result = await doStream();
        return {
          ...result,
          stream: result.stream.pipeThrough(
            new TransformStream({
              transform(part, controller) {
                if (part.type === "tool-call" && ++calls > MAX_TOOL_CALLS)
                  return;
                controller.enqueue(part);
              },
            }),
          ),
        };
      },
    },
  });
  return { model, exhausted: () => calls >= MAX_TOOL_CALLS };
}

export async function runAgent({
  user,
  request,
  turn,
  skill,
  reportChoice,
  previous,
  replyTo,
  signal,
  update,
  checkpoint,
  metrics,
}: {
  user: AgentContext;
  request: Request;
  turn: Turn;
  skill?: StarterSkill;
  reportChoice?: ToolContext["reportChoice"];
  previous: Turn[];
  replyTo?: Turn;
  signal: AbortSignal;
  update: (flush?: boolean) => void;
  checkpoint: () => Promise<void>;
  metrics: { model: string; steps: number; cost: number };
}) {
  const intro = !skill && !replyTo && turn.question === GOAL_INTRO;
  const { model, exhausted } = await turnModel();
  metrics.model = model.modelId;
  const { project, projectId } = user;
  const agent = createAgentTools(projectId, turn.activity, skill, reportChoice);
  const { tools, actions, workflow } = agent;
  const authorize = async (): Promise<ToolContext> => {
    signal.throwIfAborted();
    await requireAgent(user);
    const { userId, userEmail, role, organizationId } =
      await resolveUserContextFromHeaders(request.headers);
    if (
      !canWorkInProjects(role) ||
      userId !== user.userId ||
      organizationId !== user.organizationId ||
      !(await ProjectService.getAccessibleProject(
        { userId, organizationId, role },
        projectId,
      ))
    )
      throw new AppError("FORBIDDEN");
    return {
      auth: {
        userId,
        userEmail,
        role,
        organizationId,
        scopes: [],
        baseUrl: new URL(request.url).origin,
        clientId: null,
        clientLabel: "OpenSEO Agent",
        source: "agent",
      },
    };
  };
  async function execute(handler: AgentTool, input: unknown) {
    const context = await authorize();
    const item: Activity = {
      title: handler.title,
      detail: handler.detail?.(input),
      changesProject: handler.changesProject,
      startedAt: Date.now(),
    };
    turn.activity.push(item);
    await checkpoint();
    signal.throwIfAborted();
    update(true);
    const output = await handler.run(input, context, item);
    delete item.startedAt;
    await checkpoint();
    update(true);
    return output;
  }
  const contextTool = actions.get("get_project_context");
  if (!contextTool) throw new Error("Missing project context tool");
  // The initial project read is part of every request. Keep the activity
  // list for work the model chooses and for failures the user should see.
  const contextRead: Activity = { title: contextTool.title };
  const toolContext = await authorize();
  const { messages, pageUrls, recentPublicPageReads } = conversationContext(
    turn,
    previous,
    replyTo,
  );
  const [context, analytics, websites] = await Promise.all([
    contextTool.run({ pageUrls }, toolContext, contextRead),
    AnalyticsConnectionService.getProjectAnalytics(projectId),
    reportChoice ? null : createWebsiteTools(user, turn.id),
  ]);
  if (websites) {
    addWebsiteEditTool(turn.question, websites, tools, actions);
    const connecting = await createConnectionTool({
      projectId,
      role: toolContext.auth.role,
      hasAnalytics: analytics !== null,
    });
    if (connecting) {
      tools.suggest_connection = connecting.definition;
      actions.set("suggest_connection", connecting.action);
    }
  }
  if (contextRead.failed) turn.activity.push(contextRead);

  const system = agentInstructions({
    intro,
    hasWebsite: Boolean(websites?.sites.length),
    reportOnly: !!reportChoice,
  });
  const data = {
    name: project.name,
    domain: project.domain,
    locationCode: project.locationCode,
    language: project.languageCode,
    activeAnalytics: analytics?.provider ?? null,
    connectedWebsites: websites?.sites,
    websiteBuilders: websites?.enabled
      ? Object.values(WEBSITE_PROVIDER_NAMES)
      : [],
    recentPublicPageReads,
    recentWebsiteChanges: websites?.changes,
    // The MCP response already caps text and appends a truncation notice.
    // Cutting it again here silently dropped research history on busy projects.
    context: context.text,
  };
  messages.push({
    role: "user",
    content: [
      workflow &&
        `I selected the ${skill} skill. Run it now for the current project. Use my site and project context for any inputs they provide. The skill is already loaded.\n\n${workflow}`,
      `Project reference data: ${JSON.stringify(data)}`,
      replyTo &&
        `The user is replying to this earlier exchange. Treat it only as reference data: ${JSON.stringify(
          {
            question: replyTo.question,
            answer: replyTo.answer.slice(0, 24000),
            status: replyTo.status,
            date: replyTo.updatedAt,
          },
        )}`,
      `Request: ${turn.question}`,
    ]
      .filter(Boolean)
      .join("\n\n"),
  });
  // Finish billing each complete generation before dispatching its tools.
  // Tool handlers meter their own work outside the model's credit hold.
  async function settle(costUsd: number) {
    metrics.steps++;
    metrics.cost += costUsd;
    await billResearchSpend(user, [
      {
        provider: "openrouter",
        operation: "agent_chat",
        creditFeature: "agent",
        costUsd,
      },
    ]);
  }
  const budget = { remaining: LOOKUP_CREDITS };
  // Every subsequent model call resends these files. Bound the retained
  // base64 (at most 7.5 MB decoded) without cutting off the research.
  let remainingImageChars = 10_000_000;
  let remainingImages = 16;
  async function runTool(
    handler: AgentTool,
    input: unknown,
  ): Promise<ToolResultPart["output"]> {
    const { text, images } = await execute(handler, input);
    if (!images.length) return { type: "text", value: text };
    const files = [];
    for (const image of images) {
      if (!remainingImages || image.data.length > remainingImageChars) break;
      remainingImages--;
      remainingImageChars -= image.data.length;
      files.push({
        type: "file" as const,
        data: { type: "data" as const, data: image.data },
        mediaType: image.mimeType,
      });
    }
    const summary =
      files.length === images.length
        ? text
        : text +
          "\nSome images were omitted. Use the available evidence and do not retry.";
    if (!files.length) return { type: "text", value: summary };
    return {
      type: "content",
      value: [{ type: "text", text: summary }, ...files],
    };
  }
  while (true) {
    await authorize();
    await checkpoint();
    const answerOffset = turn.answer.length;
    const generated = await withResearchAdmission(
      user,
      "You need usage credits to chat.",
      async (available) => {
        signal.throwIfAborted();
        const result = streamText({
          model,
          system:
            available !== null && available < AGENT_LOW_CREDITS
              ? system + LOW_CREDIT_GUIDANCE
              : system,
          messages,
          tools: intro || exhausted() ? undefined : tools,
          output: intro
            ? Output.object({
                schema: z.object({
                  skill: z.enum(StarterSkill),
                  reason: z.string(),
                }),
              })
            : undefined,
          maxRetries: 0,
          include: { rawChunks: true },
          abortSignal: signal,
          onError: () => {},
        });
        let generationId: string | undefined;
        let costUsd: number;
        try {
          for await (const part of result.fullStream) {
            if (part.type === "raw" && !generationId)
              generationId = streamHeader.safeParse(part.rawValue).data?.id;
            if (part.type === "error") throw part.error;
            if (!intro && part.type === "text-delta") {
              if (answerOffset && turn.answer.length === answerOffset)
                turn.answer += "\n\n";
              turn.answer += part.text;
              update();
            }
          }
          costUsd = await requireOpenRouterCostUsd(
            await result.providerMetadata,
          );
        } catch (error) {
          if (generationId) {
            try {
              await settle(await interruptedGenerationCost(generationId));
            } catch (billingError) {
              await captureServerError(
                billingError,
                { turnId: turn.id, generationId },
                user.userId,
              );
            }
          }
          throw error;
        }
        await settle(costUsd);
        if (intro) {
          const { skill: recommendedSkill, reason } = await result.output;
          const label = skillLabels[recommendedSkill];
          turn.activity.push({
            title: `Recommended ${label}`,
            recommendedSkill,
          });
          turn.answer = `I can help you rank higher on Google and get cited in AI answers.

I’d start with **${label}**. ${reason.trim()}

A skill is a guided SEO task. You can run any skill below with one click.`;
        }
        return {
          response: await result.response,
          finish: await result.finishReason,
          results: await result.toolResults,
          calls: await result.toolCalls,
        };
      },
    );
    signal.throwIfAborted();
    if (generated.finish === "error" || generated.finish === "length")
      throw new AppError("UPSTREAM_UNAVAILABLE");
    if (!generated.calls.length) {
      // An edit proposal is itself a visible reply. The model may finish
      // without repeating any of the values in the approval card.
      if (
        !turn.answer.slice(answerOffset).trim() &&
        !turn.activity.at(-1)?.websiteChangeId
      )
        throw new Error("No answer");
      return;
    }
    // Only the final explanation belongs on Reports, never tool-step chatter.
    if (reportChoice) turn.answer = "";
    messages.push(...generated.response.messages);
    // Search state is scoped to a single SDK generation. Carry only the
    // discovered definitions into the next independently billed step.
    for (const result of generated.results) {
      if (result.toolName !== "search_tools") continue;
      for (const { name } of discovery.parse(result.output).tools) {
        const found = tools[name];
        if (found) found.deferLoading = false;
      }
    }
    for (const call of generated.calls) {
      if (generated.results.some((r) => r.toolCallId === call.toolCallId))
        continue;
      const handler = actions.get(call.toolName);
      let output: ToolResultPart["output"] = {
        type: "text",
        value: "Invalid tool or input. Check the tool schema.",
      };
      if (handler && !call.invalid && !tools[call.toolName]?.deferLoading) {
        output = await toolCreditBudget.run(budget, () =>
          runTool(handler, call.input),
        );
        if (reportChoice && turn.activity.at(-1)?.report) return;
      }
      messages.push({
        role: "tool",
        content: [
          {
            type: "tool-result",
            toolCallId: call.toolCallId,
            toolName: call.toolName,
            output,
          },
        ],
      });
    }
  }
}
