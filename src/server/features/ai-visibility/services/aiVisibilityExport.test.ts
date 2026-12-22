import { beforeEach, describe, expect, it, vi } from "vitest";
import { handleAiVisibilityDownload } from "./aiVisibilityExport";

const mocks = vi.hoisted(() => ({
  resolveUserContextFromHeaders: vi.fn(),
  getProjectForOrganization: vi.fn(),
  getProjectForMember: vi.fn(),
  getObject: vi.fn(),
}));

vi.mock("cloudflare:workers", () => ({
  env: { R2: { get: mocks.getObject } },
}));
vi.mock("@/middleware/ensure-user/resolve", () => ({
  resolveUserContextFromHeaders: mocks.resolveUserContextFromHeaders,
}));
vi.mock("@/server/lib/runtime-env", () => ({
  usesBetterAuthServer: async () => true,
}));
vi.mock("@/server/features/projects/repositories/ProjectRepository", () => ({
  ProjectRepository: {
    getProjectForOrganization: mocks.getProjectForOrganization,
    getProjectForMember: mocks.getProjectForMember,
  },
}));

const projectId = "11111111-1111-4111-8111-111111111111";
const exportId = "22222222-2222-4222-8222-222222222222";
const request = () =>
  new Request(
    `https://app.example.com/api/ai-visibility/download?projectId=${projectId}&exportId=${exportId}`,
  );

beforeEach(() => {
  mocks.resolveUserContextFromHeaders.mockResolvedValue({
    userId: "user-1",
    userEmail: "member@example.com",
    emailVerified: true,
    organizationId: "org-1",
    role: "member",
  });
  // The project belongs to the member's organization, but was not picked for
  // them; getProjectForMember is the check that decides.
  mocks.getProjectForOrganization.mockResolvedValue({ id: projectId });
  mocks.getProjectForMember.mockResolvedValue(null);
  mocks.getObject.mockResolvedValue({
    body: '{"ok":true}',
    customMetadata: {
      expiresAt: "2999-01-01T00:00:00.000Z",
      format: "json",
    },
  });
});

describe("handleAiVisibilityDownload", () => {
  it("refuses a member who was not given the project", async () => {
    const response = await handleAiVisibilityDownload(request());

    expect(response.status).toBe(404);
    expect(await response.text()).toBe("Not found");
    expect(mocks.getProjectForMember).toHaveBeenCalledWith(
      projectId,
      "org-1",
      "user-1",
    );
    expect(mocks.getProjectForOrganization).not.toHaveBeenCalled();
    expect(mocks.getObject).not.toHaveBeenCalled();
  });

  it("downloads the export for a member with access to the project", async () => {
    mocks.getProjectForMember.mockResolvedValueOnce({ id: projectId });

    const response = await handleAiVisibilityDownload(request());

    expect(response.status).toBe(200);
    expect(await response.text()).toBe('{"ok":true}');
    expect(response.headers.get("content-type")).toBe("application/json");
    expect(response.headers.get("content-disposition")).toBe(
      'attachment; filename="ai-visibility.json"',
    );
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(mocks.getObject).toHaveBeenCalledWith(
      `ai-visibility/${projectId}/exports/${exportId}`,
    );
  });
});
