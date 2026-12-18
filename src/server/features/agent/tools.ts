import { tool, toolSearch, type ToolSet } from "ai";
import { z } from "zod";
import { ProjectContextService } from "@/server/features/project-context/services/ProjectContextService";
import { PROSE_MAX_CHARS } from "@/types/schemas/projectContext";
import { asAppError } from "@/server/lib/errors";
import { registerOpenSeoTools, type ToolArgs } from "@/server/mcp/catalog";
import { instrumentMcpToolHandler } from "@/server/mcp/instrumentation";
import { objectSchema } from "@/server/mcp/output-schemas";
import type { ToolContext } from "@/server/mcp/context";
import {
  StarterSkill,
  TurnStatus,
  chatCursor,
  chatCursorSchema,
  type Activity,
} from "@/types/schemas/agent";
import { AgentRepository } from "./AgentRepository";
import { skills } from "./skills";

export type AgentTool = {
  title: string;
  changesProject?: boolean;
  run: (
    input: unknown,
    context: ToolContext,
    activity: Activity,
  ) => Promise<{
    missingGoal?: boolean;
    text: string;
    images: { data: string; mimeType: string }[];
  }>;
};

function skillBody(name: string) {
  const skill = skills.find((entry) => entry.name === name);
  if (!skill) throw new Error("Unknown skill");
  return skill.body;
}

export function createAgentTools(
  projectId: string,
  activity: Activity[],
  starter?: StarterSkill,
) {
  const tools: ToolSet = {
    search_tools: toolSearch(),
    load_skill: tool({
      description: "Load an OpenSEO skill by name before doing its workflow.",
      inputSchema: z.object({
        name: z.enum(skills.map((skill) => skill.name)),
      }),
      execute: ({ name }) => {
        const body = skillBody(name);
        activity.push({
          title: `Read ${name.replaceAll("-", " ")} skill`,
          loadedSkill: z.enum(StarterSkill).safeParse(name).data,
        });
        return body;
      },
    }),
  };
  const actions = new Map<string, AgentTool>();

  const search = z.object({
    query: z.string().trim().min(2).max(180),
    before: chatCursorSchema.optional(),
  });
  tools.search_chat_history = tool({
    description:
      "Find past exchanges in this user's private chat for this project. Use a literal word or phrase. If older is present and the relevant exchange is missing, repeat with the same query and pass older as before, even when matches is empty.",
    inputSchema: search,
  });
  actions.set("search_chat_history", {
    title: "Chat history",
    async run(input, context) {
      const { query, before } = search.parse(input);
      const { turns, older } = await AgentRepository.read(
        { userId: context.auth.userId, projectId },
        { query, page: before ? { before } : undefined },
      );
      const past = turns.filter((turn) => turn.status !== TurnStatus.Running);
      const recent = past.slice(-3);
      const matches = recent.map(({ question, answer, updatedAt }) => {
        const start = Math.max(
          0,
          answer.toLowerCase().indexOf(query.toLowerCase()) - 1200,
        );
        return {
          question: question.slice(0, 1000),
          answer: answer.slice(start, start + 4000),
          date: updatedAt,
        };
      });
      // Resume before the oldest excerpt, or after the scanned batch when
      // the Unicode prefix matched rows but the full phrase did not.
      const next = past.length > recent.length ? chatCursor(recent[0]) : older;
      return { text: JSON.stringify({ matches, older: next }), images: [] };
    },
  });

  function enableInitialGoal() {
    const inputSchema = z.object({
      goal: z.string().trim().min(1).max(PROSE_MAX_CHARS),
    });
    tools.remember_seo_goal = tool({
      description:
        "Save a specific SEO goal the user states for this project. Only fills an empty goal. Never infer a goal from research, examples or suggestions.",
      inputSchema,
    });
    actions.set("remember_seo_goal", {
      title: "Save SEO goal",
      changesProject: true,
      async run(input, _context, item) {
        const { goal } = inputSchema.parse(input);
        const saved = await ProjectContextService.saveInitialGoal(
          projectId,
          goal,
        );
        item.url = `/p/${projectId}/settings/context#current_goal`;
        if (!saved) {
          delete item.changesProject;
          item.title = "Kept existing SEO goal";
          return {
            text: "The project already has a goal. Leave it unchanged.",
            images: [],
          };
        }
        item.title = "SEO goal saved";
        return { text: `Saved the project SEO goal. ${item.url}`, images: [] };
      },
    });
  }

  registerOpenSeoTools(
    (def) => {
      // The agent always operates on one existing project.
      if (
        ["create_project", "archive_project", "list_projects"].includes(
          def.name,
        )
      )
        return;
      const schema =
        def.config.inputSchema instanceof z.ZodObject
          ? def.config.inputSchema
          : z.object(def.config.inputSchema);
      const handler = instrumentMcpToolHandler(
        def.name,
        objectSchema(def.config.outputSchema),
        def.handler,
      );
      const title = def.config.title ?? def.name.replaceAll("_", " ");
      tools[def.name] = tool({
        description: def.config.description,
        inputSchema: schema,
        deferLoading: def.name !== "get_project_context",
      });
      actions.set(def.name, {
        title,
        changesProject:
          def.config.annotations?.readOnlyHint === false || undefined,
        async run(input, context, item) {
          const args = z.record(z.string(), z.unknown()).parse(input);
          if ("projectId" in schema.shape && args.projectId !== projectId)
            throw new Error("Wrong project");
          const parsed = schema.parse(args);
          try {
            const result = await handler(
              // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- validated against this registration's schema before calling
              parsed as ToolArgs<typeof def.config.inputSchema>,
              context,
            );
            const meta = z
              .object({ url: z.string().optional() })
              .safeParse(result._meta);
            if (
              meta.success &&
              meta.data.url &&
              new URL(meta.data.url, context.auth.baseUrl).origin ===
                context.auth.baseUrl
            )
              item.url = meta.data.url;
            const text = result.content
              .flatMap((part) => (part.type === "text" ? [part.text] : []))
              .join("\n");
            const data = z
              .looseObject({})
              .safeParse(result.structuredContent).data;
            if (
              result.isError ||
              data?.status === "error" ||
              data?.ok === false
            )
              item.failed = true;
            else if (def.name === "set_search_console_site")
              item.changedGoogleConnection = "gsc";
            else if (def.name === "set_google_analytics_property")
              item.changedGoogleConnection = "ga4";
            // Some tools put the actual data (such as generated prompts) only
            // in structuredContent. Keep the text summary for large datasets.
            const details = data ? JSON.stringify(data) : "";
            return {
              missingGoal:
                def.name === "get_project_context" &&
                !item.failed &&
                Array.isArray(data?.missingSections) &&
                data.missingSections.includes("current_goal"),
              text: [text, details.length <= 24000 ? details : "", item.url]
                .filter(Boolean)
                .join("\n"),
              images: result.content.filter((part) => part.type === "image"),
            };
          } catch (error) {
            item.failed = true;
            return {
              text:
                asAppError(error)?.message ??
                "The tool failed. Do not retry this call automatically.",
              images: [],
            };
          }
        },
      });
    },
    { aliases: false },
  );
  return {
    tools,
    actions,
    enableInitialGoal,
    workflow: starter && skillBody(starter),
  };
}
