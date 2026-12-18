import { tool, toolSearch, type ToolSet } from "ai";
import { z } from "zod";
import { asAppError } from "@/server/lib/errors";
import { registerOpenSeoTools, type ToolArgs } from "@/server/mcp/catalog";
import { instrumentMcpToolHandler } from "@/server/mcp/instrumentation";
import { objectSchema } from "@/server/mcp/output-schemas";
import type { ToolContext } from "@/server/mcp/context";
import type { Activity } from "@/types/schemas/agent";
import type { PendingAction } from "./AgentRepository";
import { skills } from "./skills";

// Research calls also have readOnlyHint=false because they spend credits.
// Only these one-off lookups can skip confirmation.
// New writes, recurring work, publishing and overwrites stop for review.
const research = new Set([
  "whoami",
  "research_keywords",
  "get_domain_overview",
  "get_domain_keyword_suggestions",
  "get_backlinks_overview",
  "get_backlinks_profile",
  "get_serp_results",
  "search_google_jobs",
  "search_web",
  "scrape_page",
  "map_website",
  "search_news",
  "get_brand_profile",
  "get_website_styleguide",
  "explore_prompt",
  "get_ranked_keywords",
  "find_serp_competitors",
  "search_local_businesses",
  "get_local_serp_results",
  "get_google_business_questions",
  "get_business_profile",
  "get_business_reviews",
  "get_business_updates",
  "get_keyword_metrics",
  "get_audit_status",
]);

function needsApproval(
  name: string,
  input: Record<string, unknown>,
  readOnly: boolean,
) {
  // These use the research billing path without an up-front reservation.
  if (
    name === "research_ai_visibility_prompts" ||
    name === "generate_ai_visibility_prompts"
  )
    return true;
  if (readOnly) return false;
  if (
    Object.values(input).some(
      (value) => Array.isArray(value) && value.length > 100,
    )
  )
    return true;
  return !research.has(name);
}

type Action = {
  title: string;
  parse: (input: unknown) => Record<string, unknown>;
  confirm: (input: Record<string, unknown>) => boolean;
  run: (
    input: Record<string, unknown>,
    context: ToolContext,
    activity: Activity,
  ) => Promise<{ text: string; images: { data: string; mimeType: string }[] }>;
};

export function createAgentTools(projectId: string, activity: Activity[]) {
  const tools: ToolSet = {
    search_tools: toolSearch(),
    load_skill: tool({
      description: "Load an OpenSEO skill by name before doing its workflow.",
      inputSchema: z.object({
        name: z.enum(skills.map((skill) => skill.name)),
      }),
      execute: ({ name }) => {
        const skill = skills.find((entry) => entry.name === name);
        if (!skill) throw new Error("Unknown skill");
        activity.push({ title: `Read ${name.replaceAll("-", " ")} skill` });
        return skill.body;
      },
    }),
  };
  const actions = new Map<string, Action>();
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
        parse(input) {
          const args = z.record(z.string(), z.unknown()).parse(input);
          if ("projectId" in schema.shape && args.projectId !== projectId)
            throw new Error("Wrong project");
          return schema.parse(args);
        },
        confirm: (input) =>
          needsApproval(
            def.name,
            input,
            def.config.annotations?.readOnlyHint === true,
          ),
        async run(input, context, item) {
          try {
            const result = await handler(
              // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- validated against this registration's schema before calling, including on approval
              input as ToolArgs<typeof def.config.inputSchema>,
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
            // Some tools put the actual data (such as generated prompts) only
            // in structuredContent. Keep the text summary for large datasets.
            const details = data ? JSON.stringify(data) : "";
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
  function action(name: string, input: unknown): PendingAction {
    const definition = actions.get(name);
    if (!definition) throw new Error("Unknown tool");
    return { name, title: definition.title, input: definition.parse(input) };
  }
  return { tools, actions, action };
}
