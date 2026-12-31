import { beforeAll, expect, it, vi } from "vitest";
import { getProjectContextTool } from "./project-context";
import { getSearchConsolePerformanceTool } from "./search-console-tools";
import { makeToolContext, textContent } from "./tool-test-support";

const { db, client, seedProject } = await vi.hoisted(async () => {
  const { createAiVisibilityTestDb } =
    await import("@/server/features/ai-visibility/aiVisibilityTestDb");
  return createAiVisibilityTestDb();
});
vi.mock("cloudflare:workers", () => ({ env: { DATABASE_PROVIDER: "d1" } }));
vi.mock("@/db", () => ({ db }));
vi.mock("@/server/features/projects/services/ProjectService", () => ({
  ProjectService: { getAccessibleProject: async () => ({ id: "project_1" }) },
}));
vi.mock("@/server/features/google/oauth-config", () => ({
  hasGoogleOAuthConfig: async () => true,
}));
vi.mock("@/server/features/ga4/services/Ga4Service", () => ({
  Ga4Service: { getConnection: async () => null },
}));
vi.mock("@/server/features/gsc/services/GscService", () => ({
  GscService: {
    getConnection: async () => null,
    getPerformance: async () => ({
      siteUrl: "https://example.com/",
      request: {
        dimensions: ["query", "page"],
        startDate: "2026-05-01",
        endDate: "2026-05-25",
      },
      rows: ["service", "old", "service/"].map((path) => ({
        clicks: 0,
        impressions: 100,
        ctr: 0,
        position: 9,
        keys: ["service madison", `https://example.com/${path}`],
      })),
    }),
  },
}));

const toolContext = makeToolContext();
beforeAll(async () => {
  await seedProject();
  await client.executeMultiple(`
      INSERT INTO projects (id,organization_id,name,domain) VALUES ('project_1','organization','Example','example.com');
      INSERT INTO saved_keywords (id, project_id, keyword) VALUES ('k','project_1','service madison');
      INSERT INTO rank_tracking_configs (id, project_id, domain, serp_depth) VALUES ('c','project_1','example.com',30);
      INSERT INTO rank_tracking_keywords (id, config_id, keyword) VALUES ('t','c','madison repairs');
      INSERT INTO audits (id,project_id,started_by_user_id,start_url,status,started_at,completed_at) VALUES
        ('full','project_1','user','https://example.com','completed','2026-05-01','2026-05-01'),
        ('partial','project_1','user','https://example.com/old','completed','2026-05-02','2026-05-02'),
        ('other','project','user','https://example.com','completed','2026-05-03','2026-05-03');
      INSERT INTO audit_pages (id,audit_id,url,status_code,title) VALUES
        ('1','full','https://example.com/service',200,'Service in Madison'),
        ('2','full','https://example.com/old',200,'Old title'),
        ('3','partial','https://example.com/old',404,'Not found'),
        ('4','other','https://example.com/service',200,'Other project'),
        ('5','full','https://example.com/',200,'Loading…');
      INSERT INTO audit_issues (id,audit_id,page_id,page_url,issue_type) VALUES
        ('shell','full','5','https://example.com/','javascript-rendering-suspected');
    `);
});

it("loads the matching page alongside recent work even when a newer crawl missed it", async () => {
  const result = await getProjectContextTool.handler(
    { projectId: "project_1", pageUrls: ["https://example.com/service"] },
    toolContext,
  );
  expect(result.structuredContent.work).toMatchObject({
    recentAudits: [{ id: "partial" }, { id: "full" }],
    keywords: ["service madison"],
    tracked: ["madison repairs"],
    saved: 1,
  });
  expect(textContent(result)).toContain("Service in Madison");
});

it("reports incomplete coverage for an unrendered homepage, including when the URL omits the root slash", async () => {
  const result = await getProjectContextTool.handler(
    { projectId: "project_1", pageUrls: ["https://example.com"] },
    toolContext,
  );
  expect(result.structuredContent.pages).toMatchObject([
    {
      url: "https://example.com/",
      tagsUnavailable: "javascript-rendering-suspected",
    },
  ]);
  expect(textContent(result)).not.toContain("Loading…");
});

it("grounds search results in the latest matching crawl of this project, including failed fetches", async () => {
  const result = await getSearchConsolePerformanceTool.handler(
    { projectId: "project_1", dimensions: ["query", "page"] },
    toolContext,
  );
  if (!result.structuredContent.ok) throw new Error(textContent(result));
  expect(result.structuredContent.pages).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        url: "https://example.com/service",
        title: "Service in Madison",
        completedAt: "2026-05-01",
      }),
      {
        url: "https://example.com/old",
        status: 404,
        fetchClass: "ok",
        completedAt: "2026-05-02",
      },
    ]),
  );
  expect(result.structuredContent.pages).toHaveLength(2);
  expect(textContent(result)).toContain("Service in Madison");
});
