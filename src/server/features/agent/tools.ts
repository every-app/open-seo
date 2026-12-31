import { tool, toolSearch, type ToolSet } from "ai";
import { isPlainObject, omit } from "remeda";
import { z } from "zod";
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
import { rememberPages } from "./conversationContext";
import { skills } from "./skills";

// MCP also marks paid lookups as non-read-only because they spend credits.
const projectWrites = new Set([
  "add_rank_tracking_keywords",
  "archive_rank_tracker",
  "complete_ai_research_setup",
  "create_rank_tracker",
  "delete_report",
  "delete_report_template",
  "delete_site_audit",
  "pin_rank_tracking_keywords",
  "remove_rank_tracking_keywords",
  "remove_saved_keywords",
  "run_ai_visibility_check",
  "run_rank_tracker",
  "run_site_audit",
  "save_ai_visibility_tracker",
  "save_keywords",
  "save_project_website_setup",
  "save_report",
  "save_report_template",
  "set_ai_visibility_schedule",
  "set_google_analytics_property",
  "set_rank_tracker_schedule",
  "set_report_sharing",
  "set_search_console_site",
  "submit_indexnow_urls",
  "update_ai_research_keywords",
  "update_project_context",
]);

// Only expose useful search subjects. Never copy arbitrary arguments into chat.
function activityDetail(name: string, input: unknown) {
  const args = z.looseObject({}).safeParse(input).data;
  if (!args) return;
  if (name === "scrape_page" && typeof args.url === "string") {
    const url = URL.parse(args.url);
    if (url && ["http:", "https:"].includes(url.protocol))
      return (url.host + url.pathname).slice(0, 120);
  }
  if (name === "explore_prompt" && typeof args.prompt === "string")
    return args.prompt.slice(0, 120);
  if (name === "search_web" && typeof args.query === "string")
    return args.query.slice(0, 120);
  if (name === "get_serp_results" && Array.isArray(args.queries)) {
    return args.queries
      .map((q) =>
        typeof q === "string"
          ? q
          : z.object({ keyword: z.string() }).safeParse(q).data?.keyword,
      )
      .join(" · ")
      .slice(0, 120);
  }
  if (
    name === "get_ai_visibility_results" ||
    name === "get_ai_visibility_sources"
  ) {
    return [
      args.competitorGap ? "Competitor gaps" : undefined,
      typeof args.topic === "string" ? args.topic : undefined,
      args.groupBy === "domain" ? "Domains" : undefined,
      args.cursor ? "Next page" : undefined,
    ]
      .filter(Boolean)
      .join(" · ")
      .slice(0, 120);
  }
}

export type AgentTool = {
  detail?: (input: unknown) => string | undefined;
  title: string;
  changesProject?: boolean;
  run: (
    input: unknown,
    context: ToolContext,
    activity: Activity,
  ) => Promise<{
    text: string;
    images: { data: string; mimeType: string }[];
  }>;
};

function toolResponseFailed(name: string, data?: Record<string, unknown>) {
  return (
    data?.status === "error" ||
    data?.status === "failed" ||
    data?.ok === false ||
    (name === "run_site_audit" && !data?.auditId) ||
    (name === "run_rank_tracker" && data?.started !== true)
  );
}

function skillBody(name: string) {
  const skill = skills.find((entry) => entry.name === name);
  if (!skill) throw new Error("Unknown skill");
  return skill.body;
}

export function createAgentTools(
  projectId: string,
  activity: Activity[],
  starter?: StarterSkill,
  reportChoice?: ToolContext["reportChoice"],
) {
  const reportOnly = !!reportChoice;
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

  if (!reportOnly) {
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
        const next =
          past.length > recent.length ? chatCursor(recent[0]) : older;
        return { text: JSON.stringify({ matches, older: next }), images: [] };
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
      if (
        reportOnly &&
        projectWrites.has(def.name) &&
        def.name !== "save_report"
      )
        return;
      const registered: z.ZodObject =
        def.config.inputSchema instanceof z.ZodObject
          ? def.config.inputSchema
          : z.object(def.config.inputSchema);
      // An existing report may already be public. Never overwrite it from Reports.
      const createOnly = reportOnly && def.name === "save_report";
      const schema = createOnly
        ? registered.omit({ reportId: true, skill: true, templateId: true })
        : registered;
      const projectScoped = "projectId" in schema.shape;
      const handler = instrumentMcpToolHandler(
        def.name,
        objectSchema(def.config.outputSchema),
        def.handler,
      );
      const title = def.config.title ?? def.name.replaceAll("_", " ");
      tools[def.name] = tool({
        description: createOnly
          ? "Save one new private report using get_report_format. Choose a unique title, adding the date or a more specific subject if needed."
          : def.config.description,
        // Strip stale IDs before the SDK validates even strict tools. Other
        // unknown fields still follow each tool's own validation rules.
        inputSchema: projectScoped
          ? z.preprocess(
              (input: unknown) =>
                isPlainObject(input) ? omit(input, ["projectId"]) : input,
              schema.omit({ projectId: true }),
            )
          : schema,
        deferLoading: def.name !== "get_project_context",
      });
      actions.set(def.name, {
        title,
        detail: (input) => activityDetail(def.name, input),
        changesProject: projectWrites.has(def.name) || undefined,
        async run(input, context, item) {
          const args = z.record(z.string(), z.unknown()).parse(input);
          // Never let a model-supplied ID select the target of a read or write.
          const parsed = schema.parse(
            projectScoped ? { ...args, projectId } : args,
          );
          if (createOnly) {
            parsed.skill = starter;
            const choice = reportChoice;
            if (choice && "templateId" in choice)
              parsed.templateId = choice.templateId;
          }
          try {
            const result = await handler(
              // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- validated against this registration's schema before calling
              parsed as ToolArgs<typeof def.config.inputSchema>,
              createOnly ? { ...context, reportChoice } : context,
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
            if (result.isError || toolResponseFailed(def.name, data))
              item.failed = true;
            else if (
              def.name === "save_report" &&
              item.url &&
              typeof data?.title === "string"
            ) {
              item.report = { title: data.title, savedAt: Date.now() };
            } else if (def.name === "get_ai_visibility_answer") {
              const answer = z
                .object({
                  observation: z.object({
                    engine: z.string(),
                    prompt: z.string(),
                  }),
                })
                .safeParse(data?.data).data?.observation;
              if (answer)
                item.detail = (answer.engine + " · " + answer.prompt).slice(
                  0,
                  120,
                );
            } else if (def.name === "complete_ai_research_setup") {
              const setup = z.object({
                started: z.literal(true),
                status: z.literal("running"),
              });
              if (setup.safeParse(data?.data).success)
                item.title = "Started AI research setup";
              else delete item.changesProject;
            } else if (def.name === "set_search_console_site")
              item.changedGoogleConnection = "gsc";
            else if (def.name === "set_google_analytics_property")
              item.changedGoogleConnection = "ga4";
            // Some tools put the actual data (such as generated prompts) only
            // in structuredContent. Keep the text summary for large datasets.
            if (data && !item.failed && !reportOnly)
              rememberPages(def.name, data, item);
            const details =
              data && def.name !== "get_project_context"
                ? JSON.stringify(data)
                : "";
            return {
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
    workflow: starter && skillBody(starter),
  };
}
