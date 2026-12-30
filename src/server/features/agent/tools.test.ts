import { expect, it, vi } from "vitest";
import { asSchema } from "ai";
import { ProjectService } from "@/server/features/projects/services/ProjectService";
import { makeToolContext } from "@/server/mcp/tools/tool-test-support";
import { StarterSkill } from "@/types/schemas/agent";
import { createAgentTools } from "./tools";

vi.mock("cloudflare:workers", () => ({ env: {}, waitUntil: vi.fn() }));
vi.mock("@/server/features/projects/services/ProjectService", () => ({
  ProjectService: { getAccessibleProject: vi.fn().mockResolvedValue(null) },
}));

it("keeps project selection out of agent tools and authorizes the current project", async () => {
  const { tools, actions } = createAgentTools("selected", []);
  const schema = asSchema(tools.scrape_page.inputSchema);
  expect((await schema.jsonSchema).properties).not.toHaveProperty("projectId");
  const scrape = actions.get("scrape_page");
  if (!scrape) throw new Error("Missing scrape action");
  for (const input of [{}, { projectId: "another" }]) {
    const item = { title: scrape.title };
    await scrape.run(
      { ...input, url: "https://example.com" },
      makeToolContext({ userId: "user", role: "member" }),
      item,
    );
    expect(ProjectService.getAccessibleProject).toHaveBeenLastCalledWith(
      expect.objectContaining({ userId: "user" }),
      "selected",
    );
    expect(item).toMatchObject({ failed: true });
  }
  expect(ProjectService.getAccessibleProject).toHaveBeenCalledTimes(2);
});

it("ignores only projectId when the SDK validates a strict project tool", async () => {
  const { tools } = createAgentTools("selected", []);
  const schema = asSchema(tools.search_local_businesses.inputSchema);
  const input = { near: { latitude: 48, longitude: -122, radiusKm: 5 } };
  expect(await schema.validate?.({ ...input, projectId: "another" })).toEqual({
    success: true,
    value: input,
  });
  expect(
    await schema.validate?.({ ...input, keyword: "plumber" }),
  ).toMatchObject({
    success: false,
  });
});

it("only lets a report run create a private report, even given a public report ID", async () => {
  const skill = StarterSkill.SeoAudit;
  const { tools, actions } = createAgentTools("selected", [], skill, { skill });
  const report = {
    title: "SEO audit",
    html: "<html></html>",
    summary: "Fix the missing page",
  };
  const save = asSchema(tools.save_report.inputSchema);
  expect(
    await save.validate?.({
      ...report,
      reportId: "shared",
      templateId: "model-supplied",
      skill: "seo-report",
    }),
  ).toEqual({
    success: true,
    value: report,
  });
  for (const name of [
    "set_report_sharing",
    "delete_report",
    "save_keywords",
    "run_site_audit",
    "search_chat_history",
  ]) {
    expect(actions.has(name)).toBe(false);
  }
});
