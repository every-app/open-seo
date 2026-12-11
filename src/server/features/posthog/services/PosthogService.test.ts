import { symmetricDecrypt } from "better-auth/crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PosthogService } from "@/server/features/posthog/services/PosthogService";
import { AnalyticsProvider, AnalyticsSetupProblem } from "@/shared/analytics";

const SECRET = "test-secret-that-is-at-least-32-chars";
const mocks = vi.hoisted(() => ({
  fetch: vi.fn<typeof fetch>(),
  upsert: vi.fn<(row: { encryptedApiKey: string }) => Promise<unknown>>(),
  setActiveProvider: vi.fn(),
}));

vi.mock("cloudflare:workers", () => ({ env: {} }));
vi.mock("@/server/lib/runtime-env", () => ({
  getOptionalEnvValue: (name: string) =>
    Promise.resolve(name === "BETTER_AUTH_SECRET" ? SECRET : undefined),
}));
vi.mock(
  "@/server/features/analytics/repositories/AnalyticsKeyConnectionRepository",
  () => ({
    AnalyticsKeyConnectionRepository: {
      upsert: mocks.upsert,
      getByProjectId: vi.fn(),
    },
  }),
);
vi.mock(
  "@/server/features/analytics/services/AnalyticsConnectionService",
  () => ({
    AnalyticsConnectionService: {
      setActiveProvider: mocks.setActiveProvider,
    },
  }),
);

const input = {
  projectId: "project_1",
  organizationId: "org_1",
  userId: "user_1",
  host: "https://us.posthog.com",
  apiKey: "phx_abcdefghijklmnop1234",
  posthogProjectId: "42",
};

describe("PosthogService.connect", () => {
  const project = { id: 42, name: "Example", timezone: "Europe/Berlin" };
  beforeEach(() => {
    vi.stubGlobal("fetch", mocks.fetch);
    mocks.fetch.mockImplementation(async (url) =>
      Response.json(
        typeof url === "string" && url.endsWith("/query/")
          ? { columns: ["1"], results: [[1]] }
          : project,
      ),
    );
    mocks.upsert.mockImplementation((row: unknown) => Promise.resolve(row));
  });

  it("stores the key encrypted and makes PostHog the active provider", async () => {
    const result = await PosthogService.connect(input);

    expect(result.ok).toBe(true);
    expect(mocks.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        provider: AnalyticsProvider.PostHog,
        apiKeyHint: "1234",
        timeZone: "Europe/Berlin",
      }),
    );
    const encryptedApiKey =
      mocks.upsert.mock.calls[0]?.[0].encryptedApiKey ?? "";
    expect(encryptedApiKey).not.toContain(input.apiKey);
    await expect(
      symmetricDecrypt({ key: SECRET, data: encryptedApiKey }),
    ).resolves.toBe(input.apiKey);
    expect(mocks.setActiveProvider).toHaveBeenCalledWith(
      "project_1",
      AnalyticsProvider.PostHog,
    );
  });

  it("saves nothing when the key can read the project but not run queries", async () => {
    mocks.fetch
      .mockResolvedValueOnce(Response.json(project))
      .mockResolvedValueOnce(new Response(null, { status: 403 }));

    await expect(PosthogService.connect(input)).resolves.toEqual({
      ok: false,
      problem: AnalyticsSetupProblem.KeyRejected,
    });
    expect(mocks.upsert).not.toHaveBeenCalled();
    expect(mocks.setActiveProvider).not.toHaveBeenCalled();
  });

  it("does not activate a project whose time zone cannot be used for reports", async () => {
    mocks.fetch.mockResolvedValueOnce(
      Response.json({ ...project, timezone: "Unknown/Zone" }),
    );
    await expect(PosthogService.connect(input)).resolves.toEqual({
      ok: false,
      problem: AnalyticsSetupProblem.Unreachable,
    });
    expect(mocks.fetch).toHaveBeenCalledTimes(1);
    expect(mocks.upsert).not.toHaveBeenCalled();
  });
});
