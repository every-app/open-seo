import { beforeEach, describe, expect, it, vi } from "vitest";
import { archiveProjectTool } from "./archive-project";
import { makeToolContext, textContent } from "./tool-test-support";

const mocks = vi.hoisted(() => ({
  getAccessibleProject: vi.fn(),
  archiveProject: vi.fn(),
}));

vi.mock("@/server/features/projects/services/ProjectService", () => ({
  ProjectService: mocks,
}));

describe("archive_project MCP tool", () => {
  beforeEach(() => {
    mocks.getAccessibleProject.mockResolvedValue({
      id: "project_1",
      name: "Acme",
      domain: "acme.com",
    });
    mocks.archiveProject.mockResolvedValue({ success: true });
  });

  it("archives the project in the credential's organization and links the restore page", async () => {
    const result = await archiveProjectTool.handler(
      { projectId: "project_1" },
      makeToolContext(),
    );

    expect(mocks.archiveProject).toHaveBeenCalledWith("org_123", {
      projectId: "project_1",
    });
    expect(result.structuredContent).toMatchObject({
      projectId: "project_1",
      archived: true,
    });
    expect(textContent(result)).toBe(
      "Archived project Acme (acme.com), id project_1. The user can restore it from the Projects page: https://open-seo.test/projects",
    );
  });

  it("refuses a member, as the dashboard does", async () => {
    await expect(
      archiveProjectTool.handler(
        { projectId: "project_1" },
        makeToolContext({ role: "member" }),
      ),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(mocks.archiveProject).not.toHaveBeenCalled();
  });
});
