import { beforeEach, expect, it, vi } from "vitest";
import { member, memberProjects, projects, user } from "@/db/schema";
import { handleAiVisibilityDownload } from "./aiVisibilityExport";

const { testDb } = await vi.hoisted(async () => {
  const { createAiVisibilityTestDb } = await import("../aiVisibilityTestDb");
  return { testDb: await createAiVisibilityTestDb() };
});
vi.mock("cloudflare:workers", () => ({
  env: {
    R2: {
      get: async () => ({
        body: "[]",
        customMetadata: { expiresAt: "2999-01-01T00:00:00.000Z" },
      }),
    },
  },
}));
vi.mock("@/db", () => ({ db: testDb.db }));
vi.mock("@/db/runBatch", () => ({ runBatch: testDb.runBatch }));
vi.mock("@/server/lib/runtime-env", () => ({
  usesBetterAuthServer: async () => true,
}));
vi.mock("@/middleware/ensure-user/resolve", () => ({
  resolveUserContextFromHeaders: async () => ({
    organizationId: "organization",
    userId: "pat",
    role: "member",
  }),
}));

const picked = "00000000-0000-4000-8000-000000000001";
const other = "00000000-0000-4000-8000-000000000002";
const exportId = "00000000-0000-4000-8000-000000000003";

const status = async (projectId: string) =>
  (
    await handleAiVisibilityDownload(
      new Request(
        `https://app.example.com/api/ai-visibility/download?projectId=${projectId}&exportId=${exportId}`,
      ),
    )
  ).status;

beforeEach(async () => {
  await testDb.seedProject();
});

it("downloads an export only from a project the member may open", async () => {
  await testDb.db
    .insert(user)
    .values({ id: "pat", name: "Pat", email: "pat@example.com" });
  await testDb.db.insert(member).values({
    id: "membership",
    organizationId: "organization",
    userId: "pat",
    role: "member",
    createdAt: new Date(),
  });
  await testDb.db.insert(projects).values(
    [picked, other].map((id) => ({
      id,
      organizationId: "organization",
      name: id,
    })),
  );
  await testDb.db
    .insert(memberProjects)
    .values({ memberId: "membership", projectId: picked });
  expect(await status(picked)).toBe(200);
  expect(await status(other)).toBe(404);
});
