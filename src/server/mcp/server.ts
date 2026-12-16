import {
  McpServer,
  type StandardSchemaWithJSON,
} from "@modelcontextprotocol/server";
import { z } from "zod";
import { createMcpToolContext, type McpProps } from "@/server/mcp/context";
import { objectSchema } from "@/server/mcp/output-schemas";
import { memoizeJsonSchema } from "@/server/mcp/json-schema-memo";
import {
  instrumentMcpToolHandler,
  instrumentMcpToolInput,
} from "@/server/mcp/instrumentation";
import { registerWidgetResource } from "@/server/mcp/widget-resource";
import { rememberWidgetResult } from "@/server/mcp/widget-results";
import { MCP_WIDGET_TOOLS } from "@/shared/mcp-contracts";
import {
  showSearchConsolePerformanceTool,
  showSerpResultsTool,
} from "@/server/mcp/tools/widget-tools";
import {
  registerOpenSeoTools,
  type OpenSeoToolDefinition,
  type ToolArgs,
  type ToolSchema,
} from "@/server/mcp/catalog";

const widgetToolName = z.enum(MCP_WIDGET_TOOLS);

type ToolSchemas = {
  // Handed to the SDK, which converts them to JSON Schema for tools/list.
  inputSchema: StandardSchemaWithJSON;
  outputSchema: StandardSchemaWithJSON;
  // The same output schema as zod, for the handler instrumentation.
  outputZod: z.ZodType;
};

// Built once per isolate and shared by every per-request server (see
// transport.ts) so the SDK's JSON Schema conversion is paid once per tool, not
// once per request. The widget-source tools get a second entry for clients
// without MCP Apps support, which see an output schema without resultId.
const toolSchemaCache = new Map<string, ToolSchemas>();

function toolSchemas(
  tool: {
    name: string;
    config: { inputSchema: ToolSchema; outputSchema: ToolSchema };
  },
  omitResultId: boolean,
): ToolSchemas {
  const key = omitResultId ? `${tool.name}/no-result-id` : tool.name;
  let schemas = toolSchemaCache.get(key);
  if (!schemas) {
    // Output objects must allow added fields, including nested objects. The
    // tools/list contract test checks every registered tool for cached-client
    // compatibility; input schemas keep their existing validation rules.
    const schema = objectSchema(tool.config.outputSchema);
    const outputZod =
      omitResultId && schema instanceof z.ZodObject
        ? schema.omit({ resultId: true })
        : schema;
    schemas = {
      inputSchema: memoizeJsonSchema(objectSchema(tool.config.inputSchema)),
      outputSchema: memoizeJsonSchema(outputZod),
      outputZod,
    };
    toolSchemaCache.set(key, schemas);
  }
  return schemas;
}

function registerOpenSeoTool<
  Input extends ToolSchema,
  Output extends ToolSchema,
>(
  server: McpServer,
  tool: OpenSeoToolDefinition<Input, Output>,
  authProps: McpProps,
  supportsApps: boolean,
) {
  const widgetSource = widgetToolName.safeParse(tool.name);
  const schemas = toolSchemas(tool, !supportsApps && widgetSource.success);
  const handler = instrumentMcpToolHandler(
    tool.name,
    schemas.outputZod,
    tool.handler,
  );
  // oxlint-disable-next-line openseo/no-raw-registration -- the SDK entry point for the instrumented handler above
  server.registerTool(
    tool.name,
    {
      ...tool.config,
      // Wrapped per request, outside the isolate-wide cache: a rejection is
      // reported against this request's caller.
      inputSchema: instrumentMcpToolInput(
        tool.name,
        schemas.inputSchema,
        authProps,
      ),
      outputSchema: schemas.outputSchema,
    },
    async (args, context) => {
      const toolContext = createMcpToolContext(context, authProps);
      const result = await handler(
        // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- args were validated against the tool's own inputSchema just above
        args as ToolArgs<Input>,
        toolContext,
      );
      if (!supportsApps || !widgetSource.success) return result;
      return rememberWidgetResult(
        widgetSource.data,
        args,
        result,
        toolContext.auth,
      );
    },
  );
}

export function createOpenSeoMcpServer(
  authProps: McpProps,
  supportsApps = false,
) {
  const server = new McpServer(
    {
      name: "OpenSEO MCP",
      title: "OpenSEO",
      version: "0.0.12",
      description:
        "SEO research tools for AI agents: keyword research and metrics, SERP and local SERP results, domain and backlink analysis, rank tracking, and Google Search Console performance.",
      websiteUrl: "https://openseo.so",
      icons: [
        {
          src: "https://openseo.so/android-chrome-512x512.png",
          mimeType: "image/png",
          sizes: ["512x512"],
        },
      ],
    },
    {
      // The tool list is fixed per request and no list_changed notification
      // is ever published, so don't advertise the capability — modern clients
      // use it to decide whether to open a subscriptions/listen stream.
      // Without the pre-declaration, registerTool defaults it to true.
      capabilities: { tools: { listChanged: false } },
      // Bounds schema validation work per tools/call (GHSA-46jr-4wx8-v453).
      // The largest real input is a 2,000-keyword list, far under this.
      maxToolInputElements: 20_000,
      // ChatGPT's directory review keeps serving the last approved
      // instructions until a change passes, and this is the approved text.
      // Edit it only alongside a planned review.
      instructions:
        "OpenSEO research tools use credits. Proceed with normal focused research, but ask the user for confirmation before planned batches over 2,000 credits. OpenSEO cannot purchase credits or charge cards. Explain unsupported purchase requests without promoting subscriptions, upgrades or credit purchases, or directing users to checkout.",
    },
  );

  const register = <Input extends ToolSchema, Output extends ToolSchema>(
    tool: OpenSeoToolDefinition<Input, Output>,
  ) => registerOpenSeoTool(server, tool, authProps, supportsApps);

  if (supportsApps) {
    registerWidgetResource(server);
    register(showSerpResultsTool);
    register(showSearchConsolePerformanceTool);
  }

  registerOpenSeoTools(register);

  return server;
}
