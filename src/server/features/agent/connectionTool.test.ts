import { asSchema, type ToolSet } from "ai";
import { expect, it, vi } from "vitest";
import { z } from "zod";
import { makeToolContext } from "@/server/mcp/tools/tool-test-support";
import { type Activity, ProjectConnection } from "@/types/schemas/agent";
import { addWebsiteEditTool, createConnectionTool } from "./connectionTool";
import type { AgentTool } from "./tools";

vi.mock("@/server/features/gsc/services/GscService", () => ({
  GscService: { getConnection: async () => null },
}));

const project = {
  projectId: "p1",
  role: "owner",
  hasAnalytics: false,
};

async function offered(overrides: Partial<typeof project> = {}) {
  const suggestion = await createConnectionTool({ ...project, ...overrides });
  if (!suggestion) return null;
  const { jsonSchema } = asSchema(suggestion.definition.inputSchema);
  return (await jsonSchema).properties?.connection;
}

it("offers only missing analytics sources a manager can connect, never a CMS", async () => {
  expect(await offered()).toMatchObject({
    enum: [ProjectConnection.SearchConsole, ProjectConnection.Analytics],
  });
  // Only managers connect the project's shared sources.
  expect(await offered({ role: "member" })).toBeNull();
  expect(await offered({ hasAnalytics: true })).toMatchObject({
    enum: [ProjectConnection.SearchConsole],
  });
});

function websiteEdit(question: string, connected = false) {
  const tools: ToolSet = {};
  const actions = new Map<string, AgentTool>();
  addWebsiteEditTool(
    question,
    {
      enabled: true,
      sites: connected
        ? [{ provider: "WordPress", url: "https://example.com" }]
        : [],
      changes: [],
      tools: {
        wordpress_get_content: { inputSchema: z.object({ id: z.number() }) },
      },
      actions: new Map(),
    },
    tools,
    actions,
  );
  const edit = actions.get("prepare_website_edit");
  if (!edit) throw new Error("Missing website edit tool");
  return {
    tools,
    async request(editRequest: string) {
      const item: Activity = { title: edit.title };
      await edit.run({ editRequest }, makeToolContext(), item);
      return item;
    },
  };
}

it("won't offer a CMS connection for a change quoted from an earlier request", async () => {
  const edit = websiteEdit("Just check my title");
  const item = await edit.request("Apply the new title");
  expect(item.failed).toBe(true);
  expect(item.suggestedConnection).toBeUndefined();
});

it("offers a website connection when the user asks for a site edit", async () => {
  const edit = websiteEdit("Please apply the new title");
  expect((await edit.request("apply the new title")).suggestedConnection).toBe(
    ProjectConnection.Website,
  );
});

it("keeps a connected site's private tools out of discovery until preparing an edit", async () => {
  const edit = websiteEdit("Apply the new title", true);
  expect(edit.tools.wordpress_get_content).toBeUndefined();
  const item = await edit.request("Apply the new title");
  expect(item.suggestedConnection).toBeUndefined();
  expect(edit.tools.wordpress_get_content).toBeDefined();
});
