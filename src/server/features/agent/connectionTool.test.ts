import { asSchema } from "ai";
import { expect, it, vi } from "vitest";
import { ProjectConnection } from "@/types/schemas/agent";
import { createConnectionTool } from "./connectionTool";

vi.mock("@/server/features/gsc/services/GscService", () => ({
  GscService: { getConnection: async () => null },
}));

const project = {
  projectId: "p1",
  role: "owner",
  hasAnalytics: false,
  canConnectWebsite: true,
};

async function offered(overrides: Partial<typeof project> = {}) {
  const suggestion = await createConnectionTool({ ...project, ...overrides });
  if (!suggestion) return null;
  const { jsonSchema } = asSchema(suggestion.definition.inputSchema);
  return (await jsonSchema).properties?.connection;
}

it("offers only what is missing and this member may connect", async () => {
  expect(await offered()).toMatchObject({
    enum: Object.values(ProjectConnection),
  });
  // Only managers connect the project's shared sources.
  expect(await offered({ role: "member" })).toMatchObject({
    enum: [ProjectConnection.Website],
  });
  expect(
    await offered({ hasAnalytics: true, canConnectWebsite: false }),
  ).toMatchObject({ enum: [ProjectConnection.SearchConsole] });
});
